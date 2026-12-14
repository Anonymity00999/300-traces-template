import { ARCHIVE_SCHEMA_VERSION, bodyOf, sendJson, softSubmissionRateLimited, submissionId, text } from "./_archive.js";
import { contributionStore } from "../server/contribution-blob.js";
import { feedbackHistory, feedbackKeyId, feedbackOwner, feedbackProgress, isLetterId, isPass } from "../server/feedback-progress.js";
import { validFeedbackId, type Feedback } from "../server/feedback-service.js";

// Loading the list and checking individual statuses must not consume the
// budget for submissions. This short-lived guard counts only read requests.
const lookups = new Map<string, { started: number; count: number }>();
function lookupLimited(req: any) {
  const forwarded = req.headers?.["x-forwarded-for"] ?? req.headers?.["x-real-ip"] ?? req.socket?.remoteAddress;
  if (typeof forwarded !== "string" || !forwarded) return false;
  const ip = forwarded.split(",")[0].trim();
  const now = Date.now();
  for (const [key, item] of lookups) if (now - item.started > 600_000) lookups.delete(key);
  const item = lookups.get(ip);
  if (item) return ++item.count > 60;
  if (lookups.size >= 10_000) return true;
  lookups.set(ip, { started: now, count: 1 });
  return false;
}

/** Kept at the old URL so existing deployments do not need a new serverless function. */
export default async function handler(req: any, res: any) {
  res.setHeader("cache-control", "private, no-store");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "这个入口只接住反馈。" });
  const input = bodyOf(req) ?? {};
  const reading = input.action === "letters" || input.action === "status";
  if (reading ? lookupLimited(req) : softSubmissionRateLimited(req)) {
    res.setHeader("retry-after", "600");
    return sendJson(res, 429, { ok: false, code: "rate_limited" });
  }
  if (text(input.website, 200)) return sendJson(res, 202, {});
  if (reading || input.action === "followUp" || input.action === "linkLetter") return feedbackProgress(input, res);
  if (input.action !== undefined) return sendJson(res, 400, { ok: false, code: "invalid_action" });
  const rating = typeof input.rating === "string" ? Number(input.rating) : input.rating;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5)
    return sendJson(res, 400, { ok: false, code: "invalid_rating", error: "请先选一个星级。" });
  const rawMessage = input.message ?? "";
  const rawContact = input.contact || input.name || "";
  if (typeof rawMessage !== "string" || rawMessage.length > 1600 || typeof rawContact !== "string" || rawContact.length > 240)
    return sendJson(res, 400, { ok: false, code: "invalid_fields" });
  const message = rawMessage.trim();
  const contact = rawContact.trim();
  const id = req.headers?.["x-archive-submission-id"] ?? input.submissionId ?? submissionId(req, input);
  if (!validFeedbackId(id)) return sendJson(res, 400, { ok: false, code: "invalid_id" });
  const pass = input.participantKey;
  if (pass !== undefined && (!isPass(pass) || !isLetterId(id) || pass === id || input.receiptKey !== undefined))
    return sendJson(res, 400, { ok: false, code: "invalid_pass" });
  const trackable = !!pass || input.receiptKey !== undefined;
  if (input.receiptKey !== undefined && feedbackKeyId(input.receiptKey) !== id)
    return sendJson(res, 400, { ok: false, code: "invalid_key" });
  const pathname = `feedback/${id}.json`;
  const createdAt = new Date().toISOString();
  const record: Feedback = {
    id, schemaVersion: ARCHIVE_SCHEMA_VERSION, recordKind: "feedback", rating,
    ...(message ? { message } : {}), ...(contact ? { contact } : {}),
    ...(trackable ? { trackable: true } : {}),
    ...(pass ? { passDigest: feedbackOwner(pass) } : {}),
    createdAt, status: "received", revision: 1,
  };
  try {
    // The browser and an offline retry can both send the same letter. Never replace it.
    if (await contributionStore.create(pathname, record)) {
      if (pass) await feedbackHistory.rememberLetter(pass, record);
      return sendJson(res, 201, { ok: true, id, createdAt, trackable, message: "反馈已经收到，不会公开显示。" });
    }
    const previous = (await contributionStore.read<Feedback>(pathname))?.value;
    if (previous?.recordKind !== "feedback" || previous.id !== id || !previous.createdAt)
      return sendJson(res, 503, { ok: false, code: "unavailable" });
    // A legacy queue retry remains valid after the original device links
    // that letter. A new submission cannot claim an existing letter ID.
    const legacyReplay = previous.legacyLinked && input.receiptKey !== undefined;
    if ((!legacyReplay && previous.passDigest !== record.passDigest) || Boolean(previous.trackable) !== trackable ||
        previous.rating !== rating || (previous.message ?? "") !== message || (previous.contact ?? "") !== contact)
      return sendJson(res, 409, { ok: false, code: "submission_conflict" });
    if (pass) await feedbackHistory.rememberLetter(pass, previous);
    return sendJson(res, 200, { ok: true, id, createdAt: previous.createdAt, trackable, duplicate: true });
  } catch {
    return sendJson(res, 503, { ok: false, code: "unavailable" });
  }
}
