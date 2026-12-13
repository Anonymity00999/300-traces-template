import { newRecordId } from "./record-id";
import { personalExport } from "./participant-data";
import type { SubmissionBody } from "./submission-queue";
export const READ_KEY = "trace-archive-read-v2";
export const PERIOD_IMAGE_READ_KEY = "trace-archive-period-image-read-v1";
export const PERIOD_ARTICLE_READ_KEY = "trace-archive-period-article-read-v1";
export const PASSPORT_KEY = "trace-archive-passport-v1";
export const PASSPORT_SEEN_KEY = "trace-archive-passport-seen-v1";
export const SUBMISSION_HISTORY_KEY = "trace-archive-submission-history-v1";
export const LOCALE_KEY = "trace-archive-locale-v1";
export function localRead(key: string) {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function localWrite(key: string, value: string) {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  } catch {
    /* the in-memory copy remains usable */
  }
}
export function localStringArray(key: string) {
  try {
    const value = JSON.parse(localRead(key) || "[]");
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}
type LocalSubmission = {
  id: string;
  path: string;
  recordKind: "witness" | "event" | "guestbook" | "media" | "feedback";
  createdAt: string;
  status: "queued" | "pending" | "approved";
  record: Record<string, unknown>;
  userCode?: string;
};
export function localSubmissionHistory(): LocalSubmission[] {
  try {
    const value = JSON.parse(localRead(SUBMISSION_HISTORY_KEY) || "[]");
    return Array.isArray(value)
      ? value.filter((item): item is LocalSubmission =>
          Boolean(
            item &&
              typeof item.id === "string" &&
              typeof item.path === "string" &&
              item.record &&
              typeof item.record === "object",
          ),
        )
      : [];
  } catch {
    return [];
  }
}
function submissionKind(path: string): LocalSubmission["recordKind"] {
  if (path.includes("feedback")) return "feedback";
  if (path.includes("event-submissions")) return "event";
  if (path.includes("guestbook")) return "guestbook";
  if (path.includes("media-submissions")) return "media";
  return "witness";
}
export function rememberLocalSubmission(
  path: string,
  id: string,
  body: SubmissionBody,
  status: LocalSubmission["status"],
  createdAt = new Date().toISOString(),
) {
  // Feedback has its own delivery queue; it is not part of a personal witness archive.
  if (path.includes("guestbook") || path.includes("feedback")) return;
  const kind = submissionKind(path);
  const userCode = typeof body.participantKey === "string" ? body.participantKey : "";
  if (!userCode) return;
  const record = personalExport(userCode, [], {}, [body]).witnesses[0];
  const history = localSubmissionHistory().filter((item) => item.id !== id);
  history.push({ id, path, recordKind: kind, createdAt, status, record, userCode });
  localWrite(SUBMISSION_HISTORY_KEY, JSON.stringify(history.slice(-100)));
}

export function makePassport() {
  return newRecordId().replace(/-/g, "");
}
