import { isPlaybackFlag, playbackFlag, playbackItem } from "./media-end.ts";
import { PERIOD_AUDIO } from "./data/period-audio.ts";
import { PERIOD_IMAGES } from "./data/period-images.ts";
import { RETIRED_EVENTS } from "./data/retired-events.ts";
import { SCRATCH_FILMS } from "./data/scratch-films.ts";
import { cleanIds, cleanOpeningTimes, mergeOpeningTimes, type OpeningTimes } from "./participant-data.ts";
import { traceId } from "./reading-logic.ts";
import type { ReaderExportInput } from "./reader-export";

export type HistoryProgress = {
  ids: string[];
  periodImageIds: string[];
  periodArticleIds: string[];
  readingTime: OpeningTimes;
  scratchResetAt?: string;
};
export type HistoryPreview = {
  progress: HistoryProgress;
  total: number;
  added: number;
  updated: number;
  skipped: number;
  changed: boolean;
};
type LocalHistory = Pick<
  ReaderExportInput,
  "readIds" | "periodImageReadIds" | "periodArticleReadIds" | "readingTime" | "scratchResetAt"
>;
type ImportContext = LocalHistory &
  Pick<ReaderExportInput, "allTraces" | "relatedLinks" | "publicEventEntries">;
const format = "300-traces-history";
const exportKinds = new Set(["trace", "period-article", "film", "event", "image", "link", "audio"]);
const limit = 2000; // Same per-field bound as the reader and the progress service.

// Use explicit fields even when called with a full reader object. A portable copy
// carries no reading pass, contact details, URLs, messages or submission bodies.
export function historyBackup(input: LocalHistory) {
  const readingTime = cleanOpeningTimes(input.readingTime);
  const browsingData = {
    ids: cleanIds(input.readIds),
    periodImageIds: cleanIds(input.periodImageReadIds),
    periodArticleIds: cleanIds(input.periodArticleReadIds),
    ...(input.scratchResetAt ? { scratchResetAt: input.scratchResetAt } : {}),
  };
  if (
    !browsingData.ids.length &&
    !browsingData.periodImageIds.length &&
    !browsingData.periodArticleIds.length &&
    !Object.keys(readingTime).length &&
    !input.scratchResetAt
  )
    throw Error("empty");
  return { format, version: 1, browsingData, readingTime };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDate(value: unknown, now: number) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))
    throw Error("invalid");
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time < 0 || time > now) throw Error("invalid");
  const iso = new Date(time).toISOString();
  if (value.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z") !== iso) throw Error("invalid");
  return iso;
}

// Derive every destination key from this site's catalogue. Neither archive URLs
// nor arbitrary object keys supplied by a file are copied into the reader.
function catalogue(input: ImportContext) {
  const keys = new Map<string, string>();
  const add = (kind: string, id: string) => {
    const key = kind + "-" + id;
    if (cleanIds([key]).length === 1) keys.set(key, key);
  };
  input.allTraces.forEach((trace) => add("trace", traceId(trace)));
  for (const trace of input.allTraces) {
    const key = "trace-" + traceId(trace);
    if (!keys.has(key)) continue;
    for (const old of [traceId(trace), String(trace.id), "trace-" + trace.id])
      if (!keys.has(old)) keys.set(old, key);
  }
  for (const image of PERIOD_IMAGES) if (image.status === "approved") add("image", image.id);
  for (const sound of PERIOD_AUDIO) if (sound.status === "approved") add("audio", sound.id);
  for (const event of [...input.publicEventEntries, ...RETIRED_EVENTS]) add("event", event.id);
  for (const link of input.relatedLinks) add("link", link.id);
  for (const film of SCRATCH_FILMS) add("film", film.id);
  add("film", "main");
  return keys;
}

export function previewHistory(value: unknown, input: ImportContext): HistoryPreview {
  if (!record(value)) throw Error("invalid");
  const now = Date.now();
  const keys = catalogue(input);
  const active = new Set<string>();
  const timeline = new Set<string>();
  const played = new Set<string>();
  let skipped = 0;
  let reset: string | undefined;
  const noteReset = (date: unknown) => {
    if (date === undefined) return;
    const iso = validDate(date, now);
    if (!reset || iso > reset) reset = iso;
  };
  const data = value.browsingData;
  const times = value.readingTime === undefined ? {} : value.readingTime;
  if (!record(times)) throw Error("invalid");
  if (Object.keys(times).length > limit) throw Error("capacity");
  if (Array.isArray(data) && value.format === undefined) {
    // Historical personal exports included *displayed* timeline materials.
    // A photo or dated article was not necessarily opened by the reader.
    if (data.length > 3 * limit) throw Error("capacity");
    for (const item of data) {
      if (!record(item) || typeof item.kind !== "string" || typeof item.id !== "string")
        throw Error("invalid");
      if (!exportKinds.has(item.kind)) {
        skipped++;
        continue;
      }
      const kind = item.kind === "period-article" ? "trace" : item.kind;
      const key = keys.get(kind + "-" + item.id);
      if (!key || !key.startsWith(kind + "-")) {
        skipped++;
        continue;
      }
      if (item.kind === "period-article") timeline.add(key);
      else if (kind === "image") {
        if (
          (item.seen !== undefined && typeof item.seen !== "boolean") ||
          (item.opened !== undefined && typeof item.opened !== "boolean")
        )
          throw Error("invalid");
        if (item.seen !== false) timeline.add(key);
        if (item.opened === true) active.add(key);
      } else active.add(key);
      if (item.playedThrough === true) played.add(key);
      if (kind === "film") noteReset(item.scratchResetAt);
    }
  } else {
    if (value.format !== format || value.version !== 1 || !record(data)) throw Error("invalid");
    for (const [field, prefix] of [
      ["ids", ""],
      ["periodImageIds", "image-"],
      ["periodArticleIds", "trace-"],
    ] as const) {
      const ids = data[field];
      if (!Array.isArray(ids)) throw Error("invalid");
      if (ids.length > limit) throw Error("capacity");
      for (const id of ids) {
        if (typeof id !== "string") throw Error("invalid");
        if (!prefix && isPlaybackFlag(id)) {
          played.add(playbackItem(id));
          continue;
        }
        const key = keys.get(prefix + id);
        if (!key || !key.startsWith(prefix)) skipped++;
        else (prefix ? timeline : active).add(key);
      }
    }
    noteReset(data.scratchResetAt);
  }
  const incoming: OpeningTimes = {};
  for (const [raw, dates] of Object.entries(times)) {
    const key = keys.get(raw);
    if (!key) {
      skipped++;
      continue;
    }
    if (!record(dates)) throw Error("invalid");
    const first = validDate(dates.firstOpenedAt, now);
    const last = validDate(dates.lastOpenedAt, now);
    if (first > last) throw Error("invalid");
    const old = incoming[key];
    incoming[key] = {
      firstOpenedAt: old?.firstOpenedAt < first ? old.firstOpenedAt : first,
      lastOpenedAt: old?.lastOpenedAt > last ? old.lastOpenedAt : last,
    };
    active.add(key);
  }
  for (const key of played) {
    if (!active.has(key) || !(key === "film-main" || key.startsWith("audio-")) ||
        !cleanIds([playbackFlag(key)]).length) {
      played.delete(key);
      skipped++;
    }
  }
  const received = new Set([...active, ...timeline]);
  if (!received.size && !reset) throw Error(skipped ? "invalid" : "empty");

  const ids = new Set(input.readIds);
  const images = new Set(input.periodImageReadIds);
  const articles = new Set(input.periodArticleReadIds);
  const read = new Set(input.readIds.map((id) => keys.get(id)));
  const added = new Set<string>();
  const updated = new Set<string>();
  for (const key of active) {
    if (read.has(key)) continue;
    ids.add(key);
    added.add(key);
  }
  for (const key of played) {
    const flag = playbackFlag(key);
    if (ids.has(flag)) continue;
    ids.add(flag);
    if (!added.has(key)) updated.add(key);
  }
  for (const key of timeline) {
    const image = key.startsWith("image-");
    const group = image ? images : articles;
    const id = key.slice(6);
    if (group.has(id)) continue;
    group.add(id);
    (read.has(key) ? updated : added).add(key);
  }
  // Check the union before calling the shared time merger, which caps results.
  const union = new Set([...Object.keys(input.readingTime), ...Object.keys(incoming)]);
  if (Math.max(ids.size, images.size, articles.size, union.size) > limit) throw Error("capacity");
  const readingTime = mergeOpeningTimes(input.readingTime, incoming);
  if (Object.keys(readingTime).length !== union.size) throw Error("invalid");
  for (const key of Object.keys(incoming)) {
    const old = input.readingTime[key];
    const next = readingTime[key];
    if (
      !added.has(key) &&
      (old?.firstOpenedAt !== next.firstOpenedAt || old.lastOpenedAt !== next.lastOpenedAt)
    )
      updated.add(key);
  }
  const newerReset = reset && reset > (input.scratchResetAt ?? "");
  const scratchResetAt = newerReset ? reset : input.scratchResetAt;
  const progress = {
    ids: [...ids],
    periodImageIds: [...images],
    periodArticleIds: [...articles],
    readingTime,
    ...(scratchResetAt ? { scratchResetAt } : {}),
  };
  return {
    progress,
    added: added.size,
    updated: updated.size + Number(!!newerReset),
    total: received.size + Number(!!reset),
    skipped,
    changed: !!(added.size || updated.size || newerReset),
  };
}
