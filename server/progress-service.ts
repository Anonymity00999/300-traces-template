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

type LetterPointer = { id: string; createdAt: string };
const MAX_LETTERS = 20;

// Preserve only server-issued pointers. Never accept a list from a progress
// payload, share private letter text here, or include the list in a sync reply.
function letterPointer(item: unknown): LetterPointer {
  if (!isRecord(item) || typeof item.id !== "string" || !/^[a-f0-9]{32}$/.test(item.id) ||
      typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)))
    throw new Error("invalid_progress_letter");
  return { id: item.id, createdAt: item.createdAt };
}

function savedLetters(value: unknown): LetterPointer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_LETTERS) throw new Error("invalid_progress_letters");
  return value.map(letterPointer);
}

function addLetter(current: LetterPointer[], incoming?: LetterPointer) {
  if (!incoming || current.some(item => item.id === incoming.id)) return current;
  return [letterPointer(incoming), ...current]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, MAX_LETTERS);
}

export function createProgressService(store: ProgressStore) {
  async function load(path: string, key: string) {
    const saved = await store.read<unknown>(path);
    if (saved === null) return null;
    if (!saved.etag) throw new Error("missing_progress_version");
    const progress = decodeSaved(saved.value, key);
    return { progress, letters: isRecord(saved.value) ? saved.value.letters : undefined, etag: saved.etag };
  }

  // Reading, contribution registration and letter delivery share a single
  // compare-and-swap. A concurrent write must preserve both kinds of history.
  async function write(key: string, input: Record<string, unknown>, letter?: LetterPointer) {
    const path = `progress/${key}.json`;
    const incoming = normalize(input);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const saved = await load(path, key);
      // Only a deliberate pass registration may create an empty record.
      if (!saved && input.ensurePass !== true &&
        !ID_FIELDS.some(field => incoming.browsingData[field].length) &&
        !Object.keys(incoming.readingTime).length) return response(normalize({}), false);
      const next = saved ? merge(saved.progress, incoming) : incoming;
      const prior = savedLetters(saved?.letters);
      const letters = addLetter(prior, letter);
      if (saved && JSON.stringify(saved.progress) === JSON.stringify(next) &&
          JSON.stringify(prior) === JSON.stringify(letters)) return response(saved.progress, true);
      const record = { userCode: key, ...next, ...(letters.length ? { letters } : {}) };
      const written = saved
        ? await store.replace(path, record, saved.etag)
        : await store.create(path, record);
      if (written) return response(next, true);
      // Another device wrote first. Re-read its version before merging our changes again.
    }
    throw new Error("progress_conflict");
  }

  return {
    async read(key: string) {
      const saved = await load(`progress/${key}.json`, key);
      return response(saved?.progress ?? normalize({}), saved !== null);
    },
    save(key: string, input: Record<string, unknown>) {
      return write(key, input);
    },
    async letters(key: string) {
      const saved = await load(`progress/${key}.json`, key);
      return savedLetters(saved?.letters);
    },
    async rememberLetter(key: string, letter: LetterPointer) {
      await write(key, { ensurePass: true }, letter);
    },
  };
}
