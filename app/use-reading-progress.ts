import { recordActivity, setActivityPass } from "./reader-activity";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";
import { nextScratchTime } from "./data/scratch-films";
import {
  cleanIds,
  cleanOpeningTimes,
  cleanScratchResetAt,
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
import { needsProgressSave, traceId, traceIsRead } from "./reading-logic";
import type { Trace } from "./data/trace-types";
import type { Category, LocalOpenings } from "./completion";
import type { TimeGesture } from "./reader-clock";

export type SyncState = "local" | "empty" | "syncing" | "synced" | "waiting";
const validPass = /^[A-Za-z0-9_-]{16,80}$/;
const LEGACY_OWNER = "trace-archive-legacy-owner-v1";
const progressKey = (pass: string) => "trace-archive-personal-v3:" + pass;
interface Progress {
  ids: string[];
  scratchResetAt?: string;
  periodImageIds: string[];
  periodArticleIds: string[];
  readingTime: OpeningTimes;
}
type Snapshot = { found: boolean; progress: Progress };
const importedDraws = (key: string) => "trace-archive-import-draws-v1:" + key;

// Passive rotations normally stay local. An explicit import can also restore
// a timeline of previously displayed photos or articles, even without clicks.
function missingDraws(current: Progress, saved?: Progress) {
  const images = new Set(saved?.periodImageIds);
  const articles = new Set(saved?.periodArticleIds);
  return current.periodImageIds.some(id => !images.has(id)) ||
    current.periodArticleIds.some(id => !articles.has(id));
}

function decode(input: { ids?: unknown; browsingData?: Partial<Progress>; readingTime?: unknown }): Progress {
  const data = input.browsingData;
  return {
    ids: cleanIds(data?.ids ?? input.ids),
    scratchResetAt: cleanScratchResetAt(data?.scratchResetAt),
    periodImageIds: cleanIds(data?.periodImageIds),
    periodArticleIds: cleanIds(data?.periodArticleIds),
    readingTime: cleanOpeningTimes(input.readingTime),
  };
}
function scopedProgress(key: string, value: string): Progress | undefined {
  try {
    const data = JSON.parse(value);
    if (data?.browsingData && (data.userCode === undefined || data.userCode === key)) return decode(data);
  } catch {
    /* Never import unscoped data over a different or unreadable pass. */
  }
}
function loadLocal(key: string, allowLegacy = false): Progress {
  const value = localRead(progressKey(key));
  if (value) return scopedProgress(key, value) ?? decode({});
  const owner = localRead(LEGACY_OWNER);
  if (!allowLegacy || (owner && owner !== key)) return decode({});
  return {
    ids: cleanIds(localStringArray(READ_KEY)),
    periodImageIds: cleanIds(localStringArray(PERIOD_IMAGE_READ_KEY)),
    periodArticleIds: cleanIds(localStringArray(PERIOD_ARTICLE_READ_KEY)),
    readingTime: {},
  };
}
async function requestProgress(key: string, payload: Record<string, unknown>): Promise<Snapshot> {
  const response = await archiveRequest("/api/progress", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, ...payload }),
  });
  if (!response.ok) throw new Error("progress unavailable");
  const result = await response.json();
  if (
    typeof result?.found !== "boolean" ||
    (result.userCode !== undefined && result.userCode !== key) ||
    !Array.isArray(result.browsingData?.ids ?? result.ids)
  )
    throw new Error("invalid progress");
  if (!result.found && payload.action !== "read") throw new Error("unconfirmed pass");
  return { found: result.found, progress: result.found ? decode(result) : decode({}) };
}
function combine(local: string[], remote: string[]) {
  const merged = cleanIds([...local, ...remote]);
  return merged.length === local.length ? local : merged;
}

// Keep the persisted ordering when both tabs hold the same set in different
// orders. Only actual additions should trigger another cross-tab write.
function mergeLocal(stored: Progress, current: Progress): Progress {
  return {
    ids: combine(stored.ids, current.ids),
    periodImageIds: combine(stored.periodImageIds, current.periodImageIds),
    periodArticleIds: combine(stored.periodArticleIds, current.periodArticleIds),
    scratchResetAt: (stored.scratchResetAt ?? "") > (current.scratchResetAt ?? "")
      ? stored.scratchResetAt : current.scratchResetAt,
    readingTime: mergeOpeningTimes(stored.readingTime, current.readingTime),
  };
}

export function useReadingProgress(trigger: (gesture: TimeGesture) => void) {
  const [passport, setPassport] = useState("");
  // Ephemeral, at most one key per category. Never sent to the progress API.
  const [localOpenings, setLocalOpenings] = useState<LocalOpenings>({});
  const [readIds, setReadIds] = useState<string[]>([]);
  const [readingTime, setReadingTime] = useState<OpeningTimes>({});
  const [scratchResetAt, setScratchResetAt] = useState<string>();
  const [periodImageReadIds, setPeriodImageReadIds] = useState<string[]>([]);
  const [periodArticleReadIds, setPeriodArticleReadIds] = useState<string[]>([]);
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [baseline, setBaseline] = useState<{ key: string; snapshot: Snapshot | null }>();
  const [registeredPass, setRegisteredPass] = useState("");
  const syncReady = baseline?.key === passport;
  const [retry, setRetry] = useState(0);
  const failures = useRef(0);
  const session = useRef(0);
  const activePass = useRef("");
  const restoreAttempt = useRef(0);
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const load = useCallback((key: string, data: Progress) => {
    session.current++;
    activePass.current = key;
    setActivityPass(key);
    failures.current = 0;
    localWrite(PASSPORT_KEY, key);
    setPassport(key);
    setLocalOpenings({});
    setReadIds(data.ids);
    setScratchResetAt(data.scratchResetAt);
    setPeriodImageReadIds(data.periodImageIds);
    setPeriodArticleReadIds(data.periodArticleIds);
    setReadingTime(data.readingTime);
  }, []);
  const merge = useCallback((data: Progress) => {
    const reset = data.scratchResetAt;
    if (reset) setScratchResetAt((old) => old && old > reset ? old : reset);
    setReadIds((ids) => combine(ids, data.ids));
    setPeriodImageReadIds((ids) => combine(ids, data.periodImageIds));
    setPeriodArticleReadIds((ids) => combine(ids, data.periodArticleIds));
    setReadingTime((times) => {
      const next = mergeOpeningTimes(times, data.readingTime);
      return JSON.stringify(times) === JSON.stringify(next) ? times : next;
    });
  }, []);
  useEffect(() => {
    const previous = localRead(PASSPORT_KEY);
    const key = previous && validPass.test(previous) ? previous : makePassport();
    load(key, loadLocal(key, !previous || previous === key));
    const current = session.current;
    void requestProgress(key, { action: "read" })
      .catch(() => null)
      .then((snapshot) => {
        if (current !== session.current) return;
        if (snapshot) merge(snapshot.progress);
        // An explicit copy may already have registered this pass.
        setBaseline((prior) => (prior?.key === key ? prior : { key, snapshot }));
      });
    return () => {
      session.current++;
      restoreAttempt.current++;
    };
  }, [load, merge]);

  const cancelRestore = useCallback(() => {
    restoreAttempt.current++;
  }, []);
  const restorePass = useCallback(
    async (key: string) => {
      const attempt = ++restoreAttempt.current;
      if (!validPass.test(key)) return false;
      try {
        const snapshot = await requestProgress(key, { action: "read" });
        if (!snapshot.found || restoreAttempt.current !== attempt) return false;
        // Preserve unsynced work already on this device for the requested pass
        // only. The current reader's data belongs to a separate snapshot.
        if (key !== passport) load(key, loadLocal(key));
        else session.current++;
        merge(snapshot.progress);
        setBaseline({ key, snapshot });
        localWrite(PASSPORT_SEEN_KEY, "yes");
        recordActivity({ kind: "restore" }, key);
        return true;
      } catch {
        return false;
      }
    },
    [load, merge, passport],
  );

  // Persist immediately. Debounce network writes only, never the local snapshot.
  const browsingData = useMemo(
    () => ({ ids: readIds, periodImageIds: periodImageReadIds, periodArticleIds: periodArticleReadIds, scratchResetAt }),
    [readIds, periodImageReadIds, periodArticleReadIds, scratchResetAt],
  );
  useEffect(() => {
    if (!passport) return;
    const key = progressKey(passport);
    const current = { ...browsingData, readingTime };
    const reconcile = (event?: StorageEvent) => {
      if (activePass.current !== passport) return;
      if (event && (event.key !== key || !event.newValue || event.storageArea !== window.localStorage)) return;
      const raw = localRead(key);
      // The event can be queued behind a newer write or a pass switch.
      if (event && raw !== event.newValue) return;
      const stored = raw ? scopedProgress(passport, raw) : undefined;
      if (event && !stored) return;
      const next = stored ? mergeLocal(stored, current) : current;
      const { readingTime: times, ...data } = next;
      const value = JSON.stringify({ userCode: passport, browsingData: data, readingTime: times });
      if (value !== raw) localWrite(key, value);
      if (stored && (needsProgressSave(stored, current) ||
          next.periodImageIds.length > current.periodImageIds.length ||
          next.periodArticleIds.length > current.periodArticleIds.length)) merge(stored);
      // Another tab can switch the default pass without changing this tab.
      if (localRead(PASSPORT_KEY) !== passport) return;
      localWrite(LEGACY_OWNER, passport);
      localWrite(READ_KEY, JSON.stringify(data.ids));
      localWrite(PERIOD_IMAGE_READ_KEY, JSON.stringify(data.periodImageIds));
      localWrite(PERIOD_ARTICLE_READ_KEY, JSON.stringify(data.periodArticleIds));
    };
    window.addEventListener("storage", reconcile);
    reconcile();
    return () => window.removeEventListener("storage", reconcile);
  }, [passport, browsingData, readingTime, merge]);

  // No file data enters the sync queue until the reader confirms the preview.
  function importHistory(key: string, incoming: Progress) {
    if (!key || key !== activePass.current || key !== localRead(PASSPORT_KEY)) return false;
    const destination = progressKey(key);
    const raw = localRead(destination);
    const stored = raw ? scopedProgress(key, raw) : undefined;
    if (raw && !stored) return false;
    // A second tab may have recorded more activity since the preview opened.
    const current = { ...browsingData, readingTime };
    const next = mergeLocal(stored ?? current, mergeLocal(current, incoming));
    for (const source of [current, incoming, stored]) {
      if (source && (needsProgressSave(source, next) || missingDraws(source, next))) return false;
    }
    const { readingTime: times, ...data } = next;
    const value = JSON.stringify({ userCode: key, browsingData: data, readingTime: times });
    localWrite(destination, value);
    if (localRead(destination) !== value) return false;
    if (missingDraws(next, current)) localWrite(importedDraws(key), "yes");
    merge(next);
    setSyncState(navigator.onLine ? "syncing" : "waiting");
    setRetry(i => i + 1);
    trigger("restore");
    recordActivity({ kind: "history-import" }, key);
    return true;
  }

  const confirmRegisteredPass = useCallback(
    (key: string) => {
      if (key && key === passport) setRegisteredPass(key);
    },
    [passport],
  );

  const ensurePass = useCallback(async () => {
    if (!passport) return false;
    const snapshot = baseline?.key === passport ? baseline.snapshot : null;
    if (
      (snapshot?.found || registeredPass === passport) &&
      !needsProgressSave({ ...browsingData, readingTime }, snapshot?.progress)
    )
      return true;
    const current = session.current;
    try {
      const saved = await requestProgress(passport, { ensurePass: true, browsingData, readingTime });
      if (session.current !== current) return false;
      merge(saved.progress);
      setBaseline({ key: passport, snapshot: saved });
      return true;
    } catch {
      if (current === session.current) setSyncState("waiting");
      return false;
    }
  }, [passport, baseline, registeredPass, browsingData, readingTime, merge]);

  useEffect(() => {
    const reconnect = () => {
      failures.current = 0;
      setRetry((i) => i + 1);
    };
    const resume = () => {
      if (document.visibilityState === "visible" && syncState === "waiting") reconnect();
    };
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [syncState]);
  // Connectivity often returns before the API can acknowledge a write.
  // Retry a few times while the reader is visible, even if the browser never
  // dispatches another online event. No timers run while offline or hidden.
  useEffect(() => {
    if (syncState !== "waiting" || !navigator.onLine || document.hidden || failures.current >= 4) return;
    const timer = window.setTimeout(() => {
      if (document.hidden || !navigator.onLine) return;
      failures.current++;
      setRetry((i) => i + 1);
    }, 2500 * 2 ** failures.current);
    return () => window.clearTimeout(timer);
  }, [passport, syncState]);

  useEffect(() => {
    if (!passport || baseline?.key !== passport) return;
    const { snapshot } = baseline;
    const progress = { ...browsingData, readingTime };
    const includeDraws = localRead(importedDraws(passport)) === "yes";
    const dirty = needsProgressSave(progress, snapshot?.progress) ||
      (includeDraws && missingDraws(progress, snapshot?.progress));
    if (!dirty && snapshot) {
      if (includeDraws) localWrite(importedDraws(passport), "");
      failures.current = 0;
      setSyncState(snapshot.found || passport === registeredPass ? "synced" : "empty");
      return;
    }
    if (!navigator.onLine || (!dirty && !retry)) {
      setSyncState("waiting");
      return;
    }
    let active = true;
    const current = session.current;
    setSyncState("syncing");
    const timer = window.setTimeout(() => {
      const payload = dirty ? { ids: browsingData.ids, browsingData, readingTime } : { action: "read" };
      void requestProgress(passport, payload)
        .then((saved) => {
          if (!active || current !== session.current) return;
          if (dirty && (needsProgressSave(progress, saved.progress) ||
            (includeDraws && missingDraws(progress, saved.progress)))) {
            throw new Error("progress not acknowledged");
          }
          merge(saved.progress);
          setBaseline({ key: passport, snapshot: saved });
        })
        .catch(() => {
          if (active && current === session.current) setSyncState("waiting");
        });
    }, 1200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [passport, browsingData, readingTime, baseline, registeredPass, retry, merge]);
  function mark(category: Category | "guestbook", id: string, known = false, time = new Date().toISOString()) {
    const kind = category === "article" || category === "idea" || category === "answer" ? "trace" : category;
    const key = readableKey(kind, id);
    recordActivity({ kind: "opened", id: key, at: time }, passport);
    setReadingTime((times) => recordOpening(times, key, time));
    if (known || readSet.has(key)) return;
    if (category !== "guestbook") setLocalOpenings(previous => ({ ...previous, [category]: key }));
    trigger("read");
    setReadIds((ids) => (ids.includes(key) ? ids : [...ids, key]));
  }
  return {
    passport,
    localOpenings,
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
    cancelRestore,
    ensurePass,
    confirmRegisteredPass,
    importHistory,
    scratchResetAt,
    resetScratch: () => {
      recordActivity({ kind: "scratch-reset" }, passport);
      setScratchResetAt(nextScratchTime(readingTime, scratchResetAt));
    },
    revealScratch: (id: string) => {
      recordActivity({ kind: "scratch-open", id }, passport);
      mark("film", id, false, nextScratchTime(readingTime, scratchResetAt));
    },
    markTraceRead: (trace: Trace) => mark(trace.type, traceId(trace), traceIsRead(readSet, trace)),
    markContentRead: (kind: Exclude<ReadableKind, "trace">, id: string) => mark(kind, id),
  };
}
