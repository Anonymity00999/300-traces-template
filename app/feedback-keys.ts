import { newRecordId } from "./record-id";
import { localRead, localWrite, PASSPORT_KEY } from "./reader-storage";
import { queueSubmission, type SubmissionBody } from "./submission-queue";

// Only letters sent by previous releases may have a browser-local key.
export type LetterKey = { code: string; key: string; receivedAt: string; legacy?: boolean; linkedId?: string };
const legacyKeys = "300-traces-letter-keys-v1";
const legacyOwner = "300-traces-letter-owner-v1";
export const legacyDelivery = "300-traces-recent-feedback-v1";
const storage = (pass: string) => (pass ? "300-traces-letter-keys-v2:" + pass : legacyKeys);

// Old receipts belonged to this browser only. Preserve their lookup on the
// original local pass, never attribute them to an export or a restored pass.
export function retainLegacyLetters(pass: string) {
  if (
    pass &&
    localRead(PASSPORT_KEY) === pass &&
    !localRead(legacyOwner) &&
    (localRead(legacyKeys) || localRead(legacyDelivery))
  )
    localWrite(legacyOwner, pass);
}
export function ownsLegacyLetters(pass: string) {
  return !!pass && localRead(legacyOwner) === pass;
}

export const isLetterKey = (key: unknown): key is string =>
  typeof key === "string" && /^[a-f0-9]{32}$/.test(key);

export async function queueLetter(path: string, body: SubmissionBody, pass: string) {
  if (!pass) throw new Error("Receipt code unavailable");
  const id = newRecordId().replace(/-/g, "");
  return queueSubmission(path, { ...body, participantKey: pass }, id, pass);
}

function readLetters(name: string): LetterKey[] {
  try {
    const items = JSON.parse(localRead(name) || "[]");
    if (Array.isArray(items))
      return items.filter(
        (item) =>
          isLetterKey(item?.key) &&
          /^[A-F0-9]{8}$/.test(item.code) &&
          typeof item.receivedAt === "string" &&
          Number.isFinite(Date.parse(item.receivedAt)),
      );
  } catch {
    /* Keep new submissions available even with damaged storage. */
  }
  return [];
}

export function savedLetters(pass: string): LetterKey[] {
  if (!pass) return [];
  const current = readLetters(storage(pass));
  if (!ownsLegacyLetters(pass)) return current;
  const old = readLetters(legacyKeys).map((item) => ({ ...item, legacy: true }));
  return [...current, ...old].slice(0, 20);
}

export function rememberLetter(letter: LetterKey, pass: string) {
  const next = [letter, ...readLetters(storage(pass)).filter((item) => item.key !== letter.key)]
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 20);
  localWrite(storage(pass), JSON.stringify(next));
}

// Retain the original proof for older browsers. Only mark a verified link on
// its original pass after the server has acknowledged it.
export function markLetterLinked(letter: LetterKey, pass: string, id: string) {
  if (letter.legacy && !ownsLegacyLetters(pass)) return;
  const name = letter.legacy ? legacyKeys : storage(pass);
  const entries = readLetters(name);
  if (entries.some(item => item.key === letter.key)) {
    localWrite(name, JSON.stringify(entries.map(item => item.key === letter.key ? { ...item, linkedId: id } : item)));
  }
}

// A lost response may leave a linked letter in both the local store and the
// remote list. Match the complete original ID, never an eight-character suffix.
export async function localLetterId(item: LetterKey): Promise<string | undefined> {
  if (isLetterKey(item.linkedId)) return item.linkedId;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(item.key));
    return Array.from(new Uint8Array(digest, 0, 16), n => n.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
