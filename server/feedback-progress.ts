import { createHash } from "node:crypto";
import { sendJson } from "../api/_archive.js";
import { contributionStore } from "./contribution-blob.js";
import type { Feedback } from "./feedback-service.js";

// Only the digest names the private record. Never put the bearer key in a URL,
// an inbox response, a reading pass, or a public contribution.
export function feedbackKeyId(key: unknown) {
  if (typeof key !== "string" || !/^[0-9a-f]{32}$/.test(key)) return null;
  return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

export async function feedbackProgress(input: Record<string, unknown>, res: any) {
  const id = feedbackKeyId(input.receiptKey);
  const appending = input.action === "followUp";
  const message = typeof input.message === "string" ? input.message.trim() : "";
  const updateId = input.updateId;
  if (
    !id ||
    (appending &&
      (!message || message.length > 1600 || typeof updateId !== "string" || !/^[0-9a-f]{32}$/.test(updateId)))
  )
    return sendJson(res, 400, { ok: false, code: "invalid_fields" });

  const reply = (record: Feedback, appended = false) =>
    sendJson(res, 200, {
      ok: true,
      code: id.slice(-8).toUpperCase(),
      status: record.status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt ?? record.createdAt,
      updates: record.updates?.length ?? 0,
      ...(appended ? { updateId } : {}),
    });
  try {
    const path = `feedback/${id}.json`;
    const entry = await contributionStore.read<Feedback>(path);
    if (entry?.value.recordKind !== "feedback" || entry.value.id !== id || entry.value.trackable !== true)
      return sendJson(res, 404, { ok: false, code: "not_found" });
    const record = entry.value;
    if (!appending) return reply(record);
    if (typeof updateId !== "string") return sendJson(res, 400, { ok: false });
    const updates = record.updates ?? [];
    const prior = updates.find((update) => update.id === updateId);
    if (prior)
      return prior.message === message
        ? reply(record, true)
        : sendJson(res, 409, { ok: false, code: "conflict" });
    if (updates.length >= 50) return sendJson(res, 422, { ok: false, code: "full" });
    if (!entry.etag) throw Error("missing_feedback_version");
    const updatedAt = new Date().toISOString();
    const next: Feedback = {
      ...record,
      status: "received",
      updatedAt,
      revision: (record.revision ?? 1) + 1,
      updates: [...updates, { id: updateId, createdAt: updatedAt, message }],
    };
    if (!(await contributionStore.replace(path, next, entry.etag)))
      return sendJson(res, 409, { ok: false, code: "conflict" });
    return reply(next, true);
  } catch {
    return sendJson(res, 503, { ok: false, code: "unavailable" });
  }
}
