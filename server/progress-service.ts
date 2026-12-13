import { cleanIds, cleanOpeningTimes, cleanScratchResetAt, mergeOpeningTimes } from "../app/participant-data.js";
import type { ContributionStore } from "./contribution-service.js";

type ProgressStore = Pick<ContributionStore, "read" | "create" | "replace">;
const MAX_ATTEMPTS = 8;
const ID_FIELDS = ["ids", "periodImageIds", "periodArticleIds"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalize(input: Record<string, unknown>) {
  const data = isRecord(input.browsingData) ? input.browsingData : {};
  const scratchResetAt = cleanScratchResetAt(data.scratchResetAt);
  return {
    browsingData: {
      ids: cleanIds(data.ids ?? input.ids),
      periodImageIds: cleanIds(data.periodImageIds),
      periodArticleIds: cleanIds(data.periodArticleIds),
      ...(scratchResetAt ? { scratchResetAt } : {}),
    },
    readingTime: cleanOpeningTimes(input.readingTime),
  };
}

type Progress = ReturnType<typeof normalize>;

// Only a missing blob means "new pass". Never replace an unreadable record with a blank one.
function decodeSaved(value: unknown, key: string): Progress {
  if (!isRecord(value) || (value.userCode !== undefined && value.userCode !== key)) {
    throw new Error("invalid_progress_record");
  }
  const data = value.browsingData;
  if (data !== undefined && !isRecord(data)) throw new Error("invalid_progress_record");
  const result = normalize(value);
  // Legacy records stored ids at the top level and had no opening times.
  if (!Array.isArray(data?.ids ?? value.ids)) throw new Error("invalid_progress_record");
  if (data?.scratchResetAt !== undefined && !result.browsingData.scratchResetAt) {
    throw new Error("invalid_progress_reset");
  }
  for (const field of ID_FIELDS) {
    const raw = data?.[field] ?? (field === "ids" ? value.ids : undefined);
    if (
      raw !== undefined &&
      (!Array.isArray(raw) || new Set(raw).size !== result.browsingData[field].length)
    ) {
      throw new Error("invalid_progress_ids");
    }
  }
  if (
    value.readingTime !== undefined &&
    (!isRecord(value.readingTime) ||
      Object.keys(value.readingTime).length !== Object.keys(result.readingTime).length)
  ) {
    throw new Error("invalid_progress_times");
  }
  return result;
}

function merge(saved: Progress, incoming: Progress): Progress {
  const browsingData = { ...saved.browsingData };
  // A reset only changes which card is shown. Keep both films' reading history.
  const reset = incoming.browsingData.scratchResetAt;
  if (reset && (!browsingData.scratchResetAt || reset > browsingData.scratchResetAt)) {
    browsingData.scratchResetAt = reset;
  }
  for (const field of ID_FIELDS) {
    const ids = new Set([...saved.browsingData[field], ...incoming.browsingData[field]]);
    browsingData[field] = cleanIds([...ids]);
    if (browsingData[field].length !== ids.size) throw new Error("progress_capacity_exceeded");
  }
  const readingTime = mergeOpeningTimes(saved.readingTime, incoming.readingTime);
  if (
    Object.keys(readingTime).length !==
    Object.keys({ ...saved.readingTime, ...incoming.readingTime }).length
  ) {
    throw new Error("progress_capacity_exceeded");
  }
  return { browsingData, readingTime };
}

function response(progress: Progress, found: boolean) {
  return { found, ids: progress.browsingData.ids, ...progress };
}

export function createProgressService(store: ProgressStore) {
  async function load(path: string, key: string) {
    const saved = await store.read<unknown>(path);
    if (saved === null) return null;
    if (!saved.etag) throw new Error("missing_progress_version");
    return { progress: decodeSaved(saved.value, key), etag: saved.etag };
  }

  return {
    async read(key: string) {
      const saved = await load(`progress/${key}.json`, key);
      return response(saved?.progress ?? normalize({}), saved !== null);
    },

    async save(key: string, input: Record<string, unknown>) {
      const path = `progress/${key}.json`;
      const incoming = normalize(input);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const saved = await load(path, key);
        // Only a deliberate pass registration may create an empty record.
        if (!saved && input.ensurePass !== true &&
          !ID_FIELDS.some(field => incoming.browsingData[field].length) &&
          !Object.keys(incoming.readingTime).length) return response(normalize({}), false);
        const next = saved ? merge(saved.progress, incoming) : incoming;
        // Merge preserves existing order. Replays and older snapshots need no write.
        if (saved && JSON.stringify(saved.progress) === JSON.stringify(next)) {
          return response(saved.progress, true);
        }
        const record = { userCode: key, ...next };
        const written = saved
          ? await store.replace(path, record, saved.etag)
          : await store.create(path, record);
        if (written) return response(next, true);
        // Another device wrote first. Re-read its version before merging our changes again.
      }
      throw new Error("progress_conflict");
    },
  };
}
