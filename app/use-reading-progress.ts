import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";
import {
  cleanIds,
  cleanOpeningTimes,
  mergeOpeningTimes,
  recordOpening,
  type OpeningTimes,
} from "./participant-data";
import {
  localRead,
  localWrite,
  localStringArray,
  makePassport,
  READ_KEY,
  PERIOD_IMAGE_READ_KEY,
  PERIOD_ARTICLE_READ_KEY,
  PASSPORT_KEY,
  PASSPORT_SEEN_KEY,
} from "./reader-storage";
import { readableKey, type ReadableKind } from "./reader-catalog";
import { traceId, traceIsRead } from "./reading-logic";
import type { Trace } from "./data/trace-types";
import type { TimeGesture } from "./reader-clock";

export type SyncState = "local" | "syncing" | "synced" | "waiting";
interface Progress {
  ids: string[];
  periodImageIds: string[];
  periodArticleIds: string[];
  readingTime: OpeningTimes;
}
function decode(input: {
  ids?: unknown;
  browsingData?: Partial<Progress>;
  readingTime?: unknown;
}): Progress {
  const data = input.browsingData;
  return {
    ids: cleanIds(data?.ids ?? input.ids),
    periodImageIds: cleanIds(data?.periodImageIds),
    periodArticleIds: cleanIds(data?.periodArticleIds),
    readingTime: cleanOpeningTimes(input.readingTime),
  };
}
function loadLocal(key: string): Progress {
  const value = localRead("trace-archive-personal-v3:" + key);
  if (value) {
    try {
      const data = JSON.parse(value);
      if (data?.browsingData && (!data.userCode || data.userCode === key)) return decode(data);
    } catch {
      /* Keep older per-collection IDs available. */
    }
  }
  return {
    ids: localStringArray(READ_KEY),
    periodImageIds: localStringArray(PERIOD_IMAGE_READ_KEY),
    periodArticleIds: localStringArray(PERIOD_ARTICLE_READ_KEY),
    readingTime: {},
  };
}
async function requestProgress(key: string, payload: Record<string, unknown>) {
  const response = await archiveRequest("/api/progress", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, ...payload }),
  });
  if (!response.ok) throw new Error("progress unavailable");
  const result = await response.json();
  if (!Array.isArray(result?.ids ?? result?.browsingData?.ids)) throw new Error("invalid progress");
  return { found: result.found !== false, progress: decode(result) };
}
function combine(local: string[], remote: string[]) {
  const merged = cleanIds([...local, ...remote]);
  return merged.length === local.length ? local : merged;
}

export function useReadingProgress(trigger: (gesture: TimeGesture) => void) {
  const [passport, setPassport] = useState("");
  const [readIds, setReadIds] = useState<string[]>([]);
  const [readingTime, setReadingTime] = useState<OpeningTimes>({});
  const [periodImageReadIds, setPeriodImageReadIds] = useState<string[]>([]);
  const [periodArticleReadIds, setPeriodArticleReadIds] = useState<string[]>([]);
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [syncReady, setSyncReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const session = useRef(0);
  const restoreAttempt = useRef(0);
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const load = useCallback((key: string, data: Progress) => {
    session.current++;
    localWrite(PASSPORT_KEY, key);
    setPassport(key);
    setReadIds(data.ids);
    setPeriodImageReadIds(data.periodImageIds);
    setPeriodArticleReadIds(data.periodArticleIds);
    setReadingTime(data.readingTime);
  }, []);
  const merge = useCallback((data: Progress) => {
    setReadIds((ids) => combine(ids, data.ids));
    setPeriodImageReadIds((ids) => combine(ids, data.periodImageIds));
    setPeriodArticleReadIds((ids) => combine(ids, data.periodArticleIds));
    setReadingTime((times) => {
      const next = mergeOpeningTimes(times, data.readingTime);
      return JSON.stringify(times) === JSON.stringify(next) ? times : next;
    });
  }, []);
  useEffect(() => {
    const key = localRead(PASSPORT_KEY) || makePassport();
    load(key, loadLocal(key));
    const current = session.current;
    void requestProgress(key, { action: "read" })
      .then(({ progress }) => {
        if (current === session.current) merge(progress);
      })
      .catch(() => {
        if (current === session.current) setSyncState("waiting");
      })
      .finally(() => {
        if (current === session.current) setSyncReady(true);
      });
    return () => {
      session.current++;
      restoreAttempt.current++;
    };
  }, [load, merge]);

  const restorePass = useCallback(
    async (key: string) => {
      if (!/^[A-Za-z0-9_-]{16,80}$/.test(key)) return false;
      const attempt = ++restoreAttempt.current;
      try {
        const { found, progress } = await requestProgress(key, { action: "read" });
        if (!found || restoreAttempt.current !== attempt) return false;
        if (key === passport) merge(progress);
        else load(key, progress);
        localWrite(PASSPORT_SEEN_KEY, "yes");
        setSyncReady(true);
        return true;
      } catch {
        return false;
      }
    },
    [load, merge, passport],
  );

  // Persist immediately. Debounce network writes only, never the local snapshot.
  const browsingData = useMemo(
    () => ({ ids: readIds, periodImageIds: periodImageReadIds, periodArticleIds: periodArticleReadIds }),
    [readIds, periodImageReadIds, periodArticleReadIds],
  );
  useEffect(() => {
    if (!passport) return;
    localWrite(READ_KEY, JSON.stringify(browsingData.ids));
    localWrite(PERIOD_IMAGE_READ_KEY, JSON.stringify(browsingData.periodImageIds));
    localWrite(PERIOD_ARTICLE_READ_KEY, JSON.stringify(browsingData.periodArticleIds));
    localWrite(
      "trace-archive-personal-v3:" + passport,
      JSON.stringify({ userCode: passport, browsingData, readingTime }),
    );
  }, [passport, browsingData, readingTime]);
  useEffect(() => {
    const reconnect = () => setRetry((i) => i + 1);
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, []);
  useEffect(() => {
    if (!syncReady || !passport) return;
    let active = true;
    const current = session.current;
    setSyncState("syncing");
    const timer = window.setTimeout(() => {
      void requestProgress(passport, { ids: browsingData.ids, browsingData, readingTime })
        .then(({ progress }) => {
          if (!active || current !== session.current) return;
          merge(progress);
          setSyncState("synced");
        })
        .catch(() => {
          if (active && current === session.current) setSyncState("waiting");
        });
    }, 1200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [passport, browsingData, readingTime, syncReady, retry, merge]);
  function mark(kind: ReadableKind, id: string, known = false) {
    const key = readableKey(kind, id);
    const time = new Date().toISOString();
    setReadingTime((times) => recordOpening(times, key, time));
    if (known || readSet.has(key)) return;
    trigger("read");
    setReadIds((ids) => (ids.includes(key) ? ids : [...ids, key]));
  }
  return {
    passport,
    readIds,
    readingTime,
    readSet,
    periodImageReadIds,
    periodArticleReadIds,
    setPeriodImageReadIds,
    setPeriodArticleReadIds,
    syncReady,
    syncState,
    localStorageHydrated: Boolean(passport),
    restorePass,
    markTraceRead: (trace: Trace) => mark("trace", traceId(trace), traceIsRead(readSet, trace)),
    markContentRead: (kind: Exclude<ReadableKind, "trace">, id: string) => mark(kind, id),
  };
}
