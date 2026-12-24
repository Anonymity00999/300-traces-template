import { localRead, localWrite } from "./reader-storage";
import {
  BATCH_MS,
  dataFor,
  exitData,
  missingProgress,
  payloadBytes,
  type Progress,
  type Snapshot,
  type SyncState,
} from "./progress-batch";

type Request = (
  key: string,
  data: Record<string, unknown>,
  keepalive?: boolean,
) => Promise<Snapshot>;
export const importFlag = (pass: string) =>
  "trace-archive-import-draws-v1:" + pass;

// One controller per pass. It never owns the only copy of a footprint.
// Every load compares the durable local history with a fresh cloud snapshot.
export function createProgressSync(
  key: string,
  initial: Progress,
  request: Request,
  onMerge: (progress: Progress) => void,
  onState: (state: SyncState) => void,
) {
  let local = initial;
  let saved: Progress | undefined;
  let ready = false,
    disposed = false,
    found = false,
    durable = true;
  let due = 0,
    failures = 0,
    retryAt = 0,
    unavailable = false;
  let timer: number | undefined;
  let sending:
    | {
        readOnly: boolean;
        progress: Progress;
        promise: Promise<boolean>;
        survivesExit: boolean;
      }
    | undefined;
  let inFlightBytes = 0;
  const importing = () => Boolean(localRead(importFlag(key)));
  // While the first read is outstanding, an old local copy is not evidence
  // of a new opening. Re-read before resending a recovered backlog.
  function dirty() {
    return saved
      ? missingProgress(local, saved, importing())
      : importing() || missingProgress(local, initial);
  }

  function accept(snapshot: Snapshot) {
    saved = snapshot.progress;
    found ||= snapshot.found;
    if (snapshot.found) onMerge(snapshot.progress);
    unavailable = false;
    failures = retryAt = 0;
  }

  function schedule() {
    if (disposed) return;
    window.clearTimeout(timer);
    if (!ready) return;
    if (sending) {
      onState("syncing");
      return;
    }
    const changed = dirty();
    if (!changed && !unavailable) {
      due = failures = retryAt = 0;
      if (importing()) localWrite(importFlag(key), "");
      onState(found ? "synced" : "empty");
      return;
    }
    const now = Date.now();
    if (!due) due = now + BATCH_MS;
    const waiting = !navigator.onLine || failures > 0;
    onState(!durable ? "volatile" : waiting ? "waiting" : "pending");
    if (!navigator.onLine || (failures && (document.hidden || failures > 4)))
      return;
    // Additional readings update the payload, never the first opening's deadline.
    timer = window.setTimeout(
      () => void flush(),
      Math.max(0, (retryAt || due) - now),
    );
  }

  function fail() {
    retryAt = Date.now() + 2500 * 2 ** Math.min(failures, 3);
    failures++;
  }

  async function flush(register = false, leaving = false): Promise<boolean> {
    if (disposed || !navigator.onLine) return false;
    if (sending) {
      // A second click shares the first request. Preserve newer readings
      // during an in-flight save, including when the page is about to close.
      if (sending.readOnly && !leaving) {
        await sending.promise;
        if (disposed) return false;
        if (register || dirty()) return flush(register);
        return found;
      }
      if (
        (!leaving || sending.survivesExit) &&
        !missingProgress(local, sending.progress, importing())
      )
        return sending.promise;
      if (!leaving) {
        if (!(await sending.promise) || disposed) return false;
        return flush(register);
      }
    }
    const progress = local;
    const importToken = localRead(importFlag(key));
    const imported = Boolean(importToken);
    const changed = dirty();
    const registerNew = !found && (register || imported);
    if (!changed && !registerNew && (!unavailable || leaving)) return found;
    const readOnly = !changed && !registerNew;
    const payload = readOnly
      ? { action: "read" }
      : leaving
        ? exitData(key, progress, saved, inFlightBytes)
        : {
            ...dataFor(progress),
            ...(registerNew ? { ensurePass: true } : {}),
          };
    if (!payload) return false;
    window.clearTimeout(timer);
    due = 0;
    onState("syncing");
    // A normal small save can finish even if the user closes this tab.
    // Reserve room for a second, newer batch that may arrive during that save.
    const bytes = payloadBytes(key, payload);
    const survivesExit =
      leaving || (!readOnly && bytes + inFlightBytes <= 28 * 1024);
    if (survivesExit) inFlightBytes += bytes;
    const promise = request(key, payload, survivesExit)
      .then((snapshot) => {
        if (disposed || sending?.promise !== promise) return false;
        if (
          !readOnly &&
          (!snapshot.found ||
            missingProgress(progress, snapshot.progress, imported))
        )
          throw new Error("incomplete progress acknowledgement");
        if (
          !readOnly &&
          imported &&
          localRead(importFlag(key)) === importToken
        ) {
          // Ignore later automatic photo rotations without dropping a newer import.
          localWrite(importFlag(key), "");
        }
        accept(snapshot);
        if (readOnly && dirty()) due = Date.now();
        return snapshot.found;
      })
      .catch(() => {
        if (!disposed && sending?.promise === promise) fail();
        return false;
      })
      .finally(() => {
        if (survivesExit) inFlightBytes -= bytes;
        if (disposed || sending?.promise !== promise) return;
        sending = undefined;
        schedule();
      });
    sending = { progress, promise, survivesExit, readOnly };
    return promise;
  }

  function resume() {
    if (disposed || !ready || sending || !navigator.onLine) return;
    if (dirty() || unavailable) {
      failures = retryAt = 0;
      void flush();
    } else schedule();
  }
  function visibility() {
    if (
      document.visibilityState === "visible" &&
      (failures ? failures <= 4 && retryAt <= Date.now() : due && due <= Date.now())
    )
      schedule();
  }
  function leave() {
    if (!disposed && dirty() && (!failures || failures <= 4 && Date.now() >= retryAt)) void flush(false, true);
  }
  function offline() {
    schedule();
  }
  function show(event: PageTransitionEvent) {
    if (event.persisted) resume();
  }
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", show);
  window.addEventListener("online", resume);
  window.addEventListener("offline", offline);
  document.addEventListener("visibilitychange", visibility);
  return {
    key,
    initialize(snapshot: Snapshot | null) {
      if (disposed) return;
      // A deliberate copy/register can finish before the initial GET-equivalent.
      // Its acknowledged snapshot is newer than that bootstrap response.
      const superseded = !ready && saved !== undefined;
      ready = true;
      if (superseded) {
        schedule();
        return;
      }
      if (snapshot) accept(snapshot);
      else {
        unavailable = true;
        fail();
      }
      // Retry a previous unsent batch now, without waiting a further five minutes.
      if (
        snapshot &&
        missingProgress(
          initial,
          saved,
          importing(),
        )
      )
        due = Date.now();
      schedule();
    },
    observe(data: Progress, stored: boolean) {
      local = data;
      durable = stored;
      if (!due && !ready && missingProgress(data, initial))
        due = Date.now() + BATCH_MS;
      schedule();
    },
    registered() {
      found = true;
      schedule();
    },
    save: () => flush(),
    register: () => flush(true),
    leave,
    dispose() {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", show);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visibility);
    },
  };
}
