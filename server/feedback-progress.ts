import { createHash } from "node:crypto";
import { sendJson, validArchiveKey } from "../api/_archive.js";
import { contributionStore } from "./contribution-blob.js";
import { createProgressService } from "./progress-service.js";
import type { Feedback } from "./feedback-service.js";

export const feedbackHistory = createProgressService(contributionStore);

export function isPass(key: unknown): key is string {
  return typeof key === "string" && validArchiveKey(key);
}

export function isLetterId(id: unknown): id is string {
  return typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
}

export function feedbackOwner(pass: string) {
  return createHash("sha256").update("300-traces:feedback-owner:v1\0").update(pass).digest("hex");
}

// Old browsers issued a separate bearer key per letter. Only its digest
// names the record. A display reference or an ID never authorises a lookup.
export function feedbackKeyId(key: unknown) {
  if (!isLetterId(key)) return null;
  return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

function legacyLetter(record: Feedback) {
  return record.trackable === true && (record.passDigest === undefined || record.legacyLinked === true);
}

// Only a device presenting the original secret may explicitly link an old
// letter. The first binding wins. A retry repairs a partially written index.
async function linkLetter(pass: string, id: string, res: any) {
  const path = `feedback/${id}.json`;
  const passDigest = feedbackOwner(pass);
  for (let attempt = 0; attempt < 3; attempt++) {
    const entry = await contributionStore.read<Feedback>(path);
    if (entry?.value.recordKind !== "feedback" || entry.value.id !== id || !legacyLetter(entry.value))
      return sendJson(res, 404, { ok: false, code: "not_found" });
    const record = entry.value;
    if (record.passDigest !== undefined && record.passDigest !== passDigest)
      return sendJson(res, 409, { ok: false, code: "conflict" });
    if (!record.passDigest) {
      if (!entry.etag) throw Error("missing_feedback_version");
      const linked = { ...record, passDigest, legacyLinked: true };
      if (!(await contributionStore.replace(path, linked, entry.etag))) continue;
    }
    await feedbackHistory.rememberLetter(pass, record);
    return sendJson(res, 200, { ok: true, id, createdAt: record.createdAt });
  }
  throw Error("link_conflict");
}

export async function feedbackProgress(input: Record<string, unknown>, res: any) {
  const pass = input.participantKey;
  if (input.action === "letters" || input.action === "linkLetter") {
    if (!isPass(pass)) return sendJson(res, 400, { ok: false, code: "invalid_pass" });
    try {
      if (input.action === "letters") {
        const items = await feedbackHistory.letters(pass);
        return sendJson(res, 200, { ok: true, items });
      }
      const id = feedbackKeyId(input.receiptKey);
      if (!id || id === pass || pass === input.receiptKey)
        return sendJson(res, 400, { ok: false, code: "invalid_fields" });
      return await linkLetter(pass, id, res);
    } catch {
      return sendJson(res, 503, { ok: false, code: "unavailable" });
    }
  }

  const legacy = pass === undefined && input.id === undefined;
  const id = legacy ? feedbackKeyId(input.receiptKey) : input.id;
  const owner = isPass(pass) ? feedbackOwner(pass) : undefined;
  const appending = input.action === "followUp";
  const message = typeof input.message === "string" ? input.message.trim() : "";
  const updateId = input.updateId;
  if (
    !isLetterId(id) || (!legacy && (!owner || input.receiptKey !== undefined)) ||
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
    if (entry?.value.recordKind !== "feedback" || entry.value.id !== id || entry.value.trackable !== true ||
        !(legacy ? legacyLetter(entry.value) : entry.value.passDigest === owner))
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
