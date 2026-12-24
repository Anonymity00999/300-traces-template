import { playbackFlag } from "./media-end";
import { recordActivity, setActivityPass } from "./reader-activity";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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

import { createProgressSync, importFlag } from "./progress-sync";
import {
  missingDraws,
  type Progress,
  type Snapshot,
  type SyncState,
} from "./progress-batch";
export type { SyncState } from "./progress-batch";

const validPass = /^[A-Za-z0-9_-]{16,80}$/;
const LEGACY_OWNER = "trace-archive-legacy-owner-v1";
const progressKey = (pass: string) => "trace-archive-personal-v3:" + pass;

function decode(input: {
  ids?: unknown;
  browsingData?: Partial<Progress>;
  readingTime?: unknown;
}): Progress {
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
    if (
      !data?.browsingData ||
      (data.userCode !== undefined && data.userCode !== key)
    )
      return;
    const clean = decode(data);
    // A damaged, newer-format or over-capacity local file must never be
    // silently replaced with a smaller sanitised version during hydration.
    if (!Array.isArray(data.browsingData.ids)) return;
    for (const field of [
      "ids",
      "periodImageIds",
      "periodArticleIds",
    ] as const) {
      const raw = data.browsingData[field];
      if (
        raw !== undefined &&
        (!Array.isArray(raw) || new Set(raw).size !== clean[field].length)
      )
        return;
    }
    if (data.browsingData.scratchResetAt !== undefined && !clean.scratchResetAt)
      return;
    if (
      data.readingTime !== undefined &&
      (!data.readingTime ||
        typeof data.readingTime !== "object" ||
        Array.isArray(data.readingTime) ||
        Object.keys(data.readingTime).length !==
          Object.keys(clean.readingTime).length)
    )
      return;
    return clean;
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
async function requestProgress(
  key: string,
  payload: Record<string, unknown>,
  keepalive = false,
): Promise<Snapshot> {
  const response = await archiveRequest("/api/progress", {
    method: "POST",
    ...(keepalive ? { keepalive: true } : {}),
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
  if (!result.found && payload.action !== "read")
    throw new Error("unconfirmed pass");
  return {
    found: result.found,
    progress: result.found ? decode(result) : decode({}),
  };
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
    periodArticleIds: combine(
      stored.periodArticleIds,
      current.periodArticleIds,
    ),
    scratchResetAt:
      (stored.scratchResetAt ?? "") > (current.scratchResetAt ?? "")
        ? stored.scratchResetAt
        : current.scratchResetAt,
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
  const [periodArticleReadIds, setPeriodArticleReadIds] = useState<string[]>(
    [],
  );
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [syncReady, setSyncReady] = useState(false);
  const sync = useRef<ReturnType<typeof createProgressSync> | null>(null);
  const activePass = useRef("");
  const restoreAttempt = useRef(0);
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const merge = useCallback((data: Progress) => {
    const reset = data.scratchResetAt;
    if (reset) setScratchResetAt((old) => (old && old > reset ? old : reset));
    setReadIds((ids) => combine(ids, data.ids));
    setPeriodImageReadIds((ids) => combine(ids, data.periodImageIds));
    setPeriodArticleReadIds((ids) => combine(ids, data.periodArticleIds));
    setReadingTime((times) => {
      const next = mergeOpeningTimes(times, data.readingTime);
      return JSON.stringify(times) === JSON.stringify(next) ? times : next;
    });
  }, []);
  const load = useCallback(
    (key: string, data: Progress) => {
      sync.current?.dispose();
      activePass.current = key;
      setActivityPass(key);
      setSyncState("local");
      setSyncReady(false);
      localWrite(PASSPORT_KEY, key);
      setPassport(key);
      setLocalOpenings({});
      setReadIds(data.ids);
      setScratchResetAt(data.scratchResetAt);
      setPeriodImageReadIds(data.periodImageIds);
      setPeriodArticleReadIds(data.periodArticleIds);
      setReadingTime(data.readingTime);
      const controller = createProgressSync(
        key,
        data,
        requestProgress,
        merge,
        setSyncState,
      );
      sync.current = controller;
      return controller;
    },
    [merge],
  );
  useEffect(() => {
    const previous = localRead(PASSPORT_KEY);
    const existing = !!previous && validPass.test(previous);
    const key = existing ? previous : makePassport();
    const initial = loadLocal(key, !previous || previous === key);
    const controller = load(key, initial);
    // A freshly generated random key has no remote history. Existing keys
    // must still be checked, even when their local copy looks empty.
    const bootstrap = !existing && !initial.ids.length && !Object.keys(initial.readingTime).length
      ? Promise.resolve({ found: false, progress: decode({}) })
      : navigator.onLine
        ? requestProgress(key, { action: "read" }).catch(() => null)
        : Promise.resolve(null);
    void bootstrap.then((snapshot) => {
      if (sync.current !== controller) return;
      controller.initialize(snapshot);
      setSyncReady(true);
    });
    return () => {
      sync.current?.dispose();
      sync.current = null;
      restoreAttempt.current++;
    };
  }, [load]);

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
        if (key !== passport) {
          sync.current?.leave();
          load(key, loadLocal(key));
        }
        sync.current?.initialize(snapshot);
        setSyncReady(true);
        localWrite(PASSPORT_SEEN_KEY, "yes");
        recordActivity({ kind: "restore" }, key);
        return true;
      } catch {
        return false;
      }
    },
    [load, passport],
  );

  // Commit the pass-scoped browser copy before paint, independently of network timing.
  const browsingData = useMemo(
    () => ({
      ids: readIds,
      periodImageIds: periodImageReadIds,
      periodArticleIds: periodArticleReadIds,
      scratchResetAt,
    }),
    [readIds, periodImageReadIds, periodArticleReadIds, scratchResetAt],
  );
  useLayoutEffect(() => {
    if (!passport) return;
    const key = progressKey(passport);
    const current = { ...browsingData, readingTime };
    const reconcile = (event?: StorageEvent) => {
      if (activePass.current !== passport) return;
      if (
        event &&
        (event.key !== key ||
          !event.newValue ||
          event.storageArea !== window.localStorage)
      )
        return;
      const raw = localRead(key);
      // The event can be queued behind a newer write or a pass switch.
      if (event && raw !== event.newValue) return;
      const stored = raw ? scopedProgress(passport, raw) : undefined;
      if (raw && !stored) {
        // Do not overwrite an unreadable browser record with an empty history.
        sync.current?.observe(current, false);
        return;
      }
      const next = stored ? mergeLocal(stored, current) : current;
      if (
        stored &&
        (needsProgressSave(current, next) || missingDraws(current, next))
      ) {
        sync.current?.observe(current, false);
        return;
      }
      const { readingTime: times, ...data } = next;
      const value = JSON.stringify({
        userCode: passport,
        browsingData: data,
        readingTime: times,
      });
      if (value !== raw) localWrite(key, value);
      const storedHere =
        localRead(key) === value && Boolean(localRead(PASSPORT_KEY));
      sync.current?.observe(next, storedHere);
      if (
        stored &&
        (needsProgressSave(stored, current) ||
          next.periodImageIds.length > current.periodImageIds.length ||
          next.periodArticleIds.length > current.periodArticleIds.length)
      )
        merge(stored);
      // Another tab can switch the default pass without changing this tab.
      if (localRead(PASSPORT_KEY) !== passport) return;
      localWrite(LEGACY_OWNER, passport);
      localWrite(READ_KEY, JSON.stringify(data.ids));
      localWrite(PERIOD_IMAGE_READ_KEY, JSON.stringify(data.periodImageIds));
      localWrite(
        PERIOD_ARTICLE_READ_KEY,
        JSON.stringify(data.periodArticleIds),
      );
    };
    window.addEventListener("storage", reconcile);
    reconcile();
    return () => window.removeEventListener("storage", reconcile);
  }, [passport, browsingData, readingTime, merge]);

  // No file data enters the sync queue until the reader confirms the preview.
  function importHistory(key: string, incoming: Progress) {
    if (!key || key !== activePass.current || key !== localRead(PASSPORT_KEY))
      return false;
    const destination = progressKey(key);
    const raw = localRead(destination);
    const stored = raw ? scopedProgress(key, raw) : undefined;
    if (raw && !stored) return false;
    // A second tab may have recorded more activity since the preview opened.
    const current = { ...browsingData, readingTime };
    const next = mergeLocal(stored ?? current, mergeLocal(current, incoming));
    for (const source of [current, incoming, stored]) {
      if (
        source &&
        (needsProgressSave(source, next) || missingDraws(source, next))
      )
        return false;
    }
    const { readingTime: times, ...data } = next;
    const value = JSON.stringify({
      userCode: key,
      browsingData: data,
      readingTime: times,
    });
    // A confirmed import may consist entirely of a later timestamp or
    // passive draws. Persist its intent before accepting the merged file.
    const flag = importFlag(key);
    const prior = localRead(flag);
    const token = Date.now() + "-" + Math.random().toString(36).slice(2);
    localWrite(flag, token);
    if (localRead(flag) !== token) return false;
    localWrite(destination, value);
    if (localRead(destination) !== value) {
      if (localRead(flag) === token) localWrite(flag, prior ?? "");
      return false;
    }
    merge(next);
    sync.current?.observe(next, true);
    void sync.current?.save();
    trigger("restore");
    recordActivity({ kind: "history-import" }, key);
    return true;
  }

  const confirmRegisteredPass = useCallback((key: string) => {
    if (sync.current?.key === key) sync.current.registered();
  }, []);
  const ensurePass = useCallback(
    () => sync.current?.register() ?? Promise.resolve(false),
    [],
  );
  const syncNow = useCallback(
    () => sync.current?.save() ?? Promise.resolve(false),
    [],
  );

  function mark(
    category: Category | "guestbook",
    id: string,
    known = false,
    time = new Date().toISOString(),
  ) {
    const kind =
      category === "article" || category === "idea" || category === "answer"
        ? "trace"
        : category;
    const key = readableKey(kind, id);
    recordActivity({ kind: "opened", id: key, at: time }, passport);
    setReadingTime((times) => recordOpening(times, key, time));
    if (known || readSet.has(key)) return;
    if (category !== "guestbook")
      setLocalOpenings((previous) => ({ ...previous, [category]: key }));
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
    syncNow,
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
    confirmPlayback: (kind: "audio" | "film", id: string) => {
      if (!passport || activePass.current !== passport) return;
      const item = readableKey(kind, id);
      const flag = playbackFlag(item);
      setReadIds((ids) =>
        ids.length < 2000 && ids.includes(item) && !ids.includes(flag)
          ? [...ids, flag] : ids,
      );
    },
    markTraceRead: (trace: Trace) =>
      mark(trace.type, traceId(trace), traceIsRead(readSet, trace)),
    markContentRead: (kind: Exclude<ReadableKind, "trace">, id: string) =>
      mark(kind, id),
  };
}
