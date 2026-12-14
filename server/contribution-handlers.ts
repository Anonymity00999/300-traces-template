import { createHash } from "node:crypto";
import { bodyOf, isAdmin, sendJson, submissionId, validArchiveKey } from "../api/_archive.js";
import { ContributionError } from "../app/contribution-logic.js";
import { createContributionService } from "./contribution-service.js";
import { contributionStore } from "./contribution-blob.js";
import { createProgressService } from "./progress-service.js";
const service = createContributionService(contributionStore);
const progress = createProgressService(contributionStore);
// An exhibition may share one public IP; anonymous passes get separate buckets.
// Buckets are transient and do not persist IP addresses or participant identifiers.
const buckets = new Map<string, { start: number; count: number }>();
function limited(req: any, input: Record<string, unknown>) {
  const now = Date.now(), window = 600_000;
  for (const [key, value] of buckets) if (now - value.start > window) buckets.delete(key);
  const ip = String(req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0];
  const pass = typeof input.participantKey === "string" && /^[A-Za-z0-9_-]{16,80}$/.test(input.participantKey) ? input.participantKey : ip;
  const receiving = input.action === "receipts";
  for (const [value, maximum] of [[`${receiving ? "receipts" : "pass"}:${pass}`, receiving ? 12 : 6], [`network:${ip}`, 120]] as const) {
    const key = createHash("sha256").update(value).digest("hex"), bucket = buckets.get(key) || { start: now, count: 0 };
    if (bucket.count >= maximum || buckets.size > 10_000) return true;
    bucket.count++;buckets.set(key, bucket);
  }
  return false;
}
function errorResponse(res: any, error: unknown) {
  const status = error instanceof ContributionError ? error.status : 503;
  return sendJson(res, status, { ok: false, code: error instanceof ContributionError ? error.code : "unavailable" });
}
export async function contributionHandler(req: any, res: any) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  try {
    if (req.method === "GET") {
      const payload = await service.publicList();
      res.setHeader("cache-control", req.query?.revision ? "no-store" : "public, max-age=0, s-maxage=60, must-revalidate");
      res.setHeader("etag", `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex")}"`);
      return sendJson(res, 200, payload);
    }
    res.setHeader("cache-control", "no-store");
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, code: "method_not_allowed" });
    const input = bodyOf(req);
    if (JSON.stringify(input).length > 8000) return sendJson(res, 413, { ok: false, code: "invalid_fields" });
    if (input.website) return sendJson(res, 400, { ok: false, code: "unavailable" });
    if (limited(req, input)) { res.setHeader("retry-after", "600"); return sendJson(res, 429, { ok: false, code: "rate_limited" }); }
    if (input.action === "receipts") {
      res.setHeader("cache-control", "private, no-store");
      if (typeof input.participantKey !== "string" || !validArchiveKey(input.participantKey))
        return sendJson(res, 400, { ok: false, code: "invalid_pass" });
      const items = await service.receipts(input.participantKey, input.localIds);
      return sendJson(res, 200, { ok: true, items });
    }
    const result = await service.submit(submissionId(req, input), input);
    // A contributor may have no opened articles yet. A retry of the same
    // submission also repairs a pass registration interrupted after storage.
    if (typeof input.participantKey === "string" && validArchiveKey(input.participantKey)) {
      // Do not publish a lookup entry before the reading pass can be restored.
      await progress.save(input.participantKey, { ensurePass: true });
      await service.rememberReceipt(input.participantKey, result);
    }
    return sendJson(res, result.duplicate ? 200 : 201, { ok: true, ...result });
  } catch (error) { return errorResponse(res, error); }
}
export async function contributionReviewHandler(req: any, res: any) {
  res.setHeader("cache-control", "no-store");res.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (!isAdmin(req)) return sendJson(res, 401, { ok: false, code: "unauthorised" });
  try {
    if (req.method === "GET") return sendJson(res, 200, { items: await service.reviewList() });
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, code: "method_not_allowed" });
    const input = bodyOf(req);if (JSON.stringify(input).length > 8000) return sendJson(res, 413, { ok: false, code: "invalid_fields" });
    return sendJson(res, 200, { ok: true, ...await service.review(input) });
  } catch (error) { return errorResponse(res, error); }
}
export const ownContributionRecords = (key: string) => service.indexedRecords(key);
