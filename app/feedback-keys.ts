import { newRecordId } from "./record-id";
import { localRead, localWrite } from "./reader-storage";
import { queueSubmission, type SubmissionBody } from "./submission-queue";

// Keep a separate key per letter. A short display code and a reading pass
// can neither recover the letter nor authorise a follow-up.
export type LetterKey = { code: string; key: string; receivedAt: string };
const storage = "300-traces-letter-keys-v1";
export const isLetterKey = (key: unknown): key is string =>
  typeof key === "string" && /^[a-f0-9]{32}$/.test(key);

export async function queueLetter(path: string, body: SubmissionBody) {
  // Older WebViews can still send an ordinary letter, with no lookup capability.
  if (!crypto.subtle) return queueSubmission(path, body);
  const receiptKey = newRecordId().replace(/-/g, "");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(receiptKey));
  const id = Array.from(new Uint8Array(digest, 0, 16), (n) => n.toString(16).padStart(2, "0")).join("");
  return queueSubmission(path, { ...body, receiptKey }, id);
}

export function savedLetters(): LetterKey[] {
  try {
    const items = JSON.parse(localRead(storage) || "[]");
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

export function rememberLetter(letter: LetterKey) {
  const next = [letter, ...savedLetters().filter((item) => item.key !== letter.key)]
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 20);
  localWrite(storage, JSON.stringify(next));
}

export function forgetLetter(key: string) {
  localWrite(storage, JSON.stringify(savedLetters().filter((letter) => letter.key !== key)));
  return !savedLetters().some((item) => item.key === key);
}
