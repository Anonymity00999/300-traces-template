import { ARCHIVE_SCHEMA_VERSION, bodyOf, sendJson, softSubmissionRateLimited, submissionId, text } from "./_archive.js";
import { contributionStore } from "../server/contribution-blob.js";
import { feedbackKeyId, feedbackProgress } from "../server/feedback-progress.js";
import { validFeedbackId, type Feedback } from "../server/feedback-service.js";

/** Kept at the old URL so existing deployments do not need a new serverless function. */
export default async function handler(req: any, res: any) {
  res.setHeader("cache-control", "private, no-store");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "这个入口只接住反馈。" });
  if (softSubmissionRateLimited(req)) return sendJson(res, 429, { error: "请稍后再留下反馈。" });
  const input = bodyOf(req) ?? {};
  if (text(input.website, 200)) return sendJson(res, 202, {});
  if (input.action === "status" || input.action === "followUp") return feedbackProgress(input, res);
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
  const trackable = input.receiptKey !== undefined;
  if (trackable && feedbackKeyId(input.receiptKey) !== id)
    return sendJson(res, 400, { ok: false, code: "invalid_key" });
  const pathname = `feedback/${id}.json`;
  const createdAt = new Date().toISOString();
  const record: Feedback = {
    id, schemaVersion: ARCHIVE_SCHEMA_VERSION, recordKind: "feedback", rating,
    ...(message ? { message } : {}), ...(contact ? { contact } : {}),
    ...(trackable ? { trackable: true } : {}),
    createdAt, status: "received", revision: 1,
  };
  try {
    // The browser and an offline retry can both send the same letter. Never replace it.
    if (await contributionStore.create(pathname, record))
      return sendJson(res, 201, { ok: true, id, createdAt, trackable, message: "反馈已经收到，不会公开显示。" });
    const previous = (await contributionStore.read<Feedback>(pathname))?.value;
    if (previous?.recordKind !== "feedback" || previous.id !== id || !previous.createdAt)
      return sendJson(res, 503, { ok: false, code: "unavailable" });
    if (Boolean(previous.trackable) !== trackable || previous.rating !== rating || (previous.message ?? "") !== message || (previous.contact ?? "") !== contact)
      return sendJson(res, 409, { ok: false, code: "submission_conflict" });
    return sendJson(res, 200, { ok: true, id, createdAt: previous.createdAt, trackable, duplicate: true });
  } catch {
    return sendJson(res, 503, { ok: false, code: "unavailable" });
  }
}
