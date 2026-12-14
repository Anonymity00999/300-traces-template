import { newRecordId } from "./record-id";
import { localRead, localWrite, PASSPORT_KEY } from "./reader-storage";
import { queueSubmission, type SubmissionBody } from "./submission-queue";

// Keep a separate key per letter. A short display code and a reading pass
// can neither recover the letter nor authorise a follow-up.
export type LetterKey = { code: string; key: string; receivedAt: string; legacy?: boolean };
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
  // Older WebViews can still send an ordinary letter, with no lookup capability.
  if (!crypto.subtle) return queueSubmission(path, body, undefined, pass);
  const receiptKey = newRecordId().replace(/-/g, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(receiptKey));
  const id = Array.from(new Uint8Array(digest, 0, 16), (n) => n.toString(16).padStart(2, "0")).join("");
  return queueSubmission(path, { ...body, receiptKey }, id, pass);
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
