import type { OpeningTimes } from "./participant-data";
import { needsProgressSave } from "./reading-logic.ts";

export const BATCH_MS = 5 * 60 * 1000;
export interface Progress {
  ids: string[];
  scratchResetAt?: string;
  periodImageIds: string[];
  periodArticleIds: string[];
  readingTime: OpeningTimes;
}
export type Snapshot = { found: boolean; progress: Progress };
export type SyncState =
  | "local"
  | "empty"
  | "pending"
  | "syncing"
  | "synced"
  | "waiting"
  | "volatile";

export function missingDraws(current: Progress, saved?: Progress) {
  const images = new Set(saved?.periodImageIds);
  const articles = new Set(saved?.periodArticleIds);
  return (
    current.periodImageIds.some((id) => !images.has(id)) ||
    current.periodArticleIds.some((id) => !articles.has(id))
  );
}

// Match production: merge both the earliest and latest opening, even after a repeated visit.
export function missingProgress(
  sent: Progress,
  saved?: Progress,
  importing = false,
) {
  return (
    needsProgressSave(sent, saved) || (importing && missingDraws(sent, saved))
  );
}

export function dataFor(progress: Progress) {
  const { readingTime, ...browsingData } = progress;
  return { ids: progress.ids, browsingData, readingTime };
}

// Keepalive has a small shared request-body budget. Fall back to a mergeable
// delta, then prioritise new IDs. Never clear the local copy on dispatch.
export const EXIT_BYTES = 60 * 1024;
export function payloadBytes(key: string, value: object) {
  return new TextEncoder().encode(JSON.stringify({ key, ...value })).length;
}

export function exitData(
  key: string,
  progress: Progress,
  saved?: Progress,
  inFlight = 0,
) {
  const body = dataFor(progress);
  const fits = (value: object) =>
    payloadBytes(key, value) + inFlight <= EXIT_BYTES;
  if (fits(body)) return body;
  const known = new Set(saved?.ids);
  const ids = progress.ids.filter((id) => !known.has(id));
  const readingTime = Object.fromEntries(
    Object.entries(progress.readingTime).filter(([id, time]) => {
      const prior = saved?.readingTime[id];
      return (
        !prior ||
        time.firstOpenedAt < prior.firstOpenedAt ||
        time.lastOpenedAt > prior.lastOpenedAt
      );
    }),
  );
  const delta = {
    browsingData: { ids, scratchResetAt: progress.scratchResetAt },
    readingTime,
  };
  if (fits(delta)) return delta;
  // Large imports can exceed even the delta limit. The next ordinary sync
  // reconciles missing dates and any remaining IDs against the server reply.
  let end = ids.length;
  while (
    end &&
    !fits({ browsingData: { ...delta.browsingData, ids: ids.slice(0, end) } })
  )
    end = Math.floor(end / 2);
  if (!end && !progress.scratchResetAt) return null;
  const part = {
    browsingData: { ...delta.browsingData, ids: ids.slice(0, end) },
  };
  return fits(part) ? part : null;
}
