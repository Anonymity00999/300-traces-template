import { list } from "@vercel/blob";
import { bodyOf, sendJson, validSubmissionId } from "../api/_archive.js";
import { contributionStore } from "./contribution-blob.js";

type Status = "received" | "read" | "handled";
export type Feedback = {
  id: string;
  schemaVersion?: number;
  recordKind: "feedback";
  rating?: number;
  message?: string;
  contact?: string;
  createdAt: string;
  status: Status;
  revision?: number;
  updatedAt?: string;
  trackable?: boolean;
  passDigest?: string;
  legacyLinked?: boolean;
  updates?: { id: string; createdAt: string; message: string }[];
};

const PREFIX = "feedback/";
const PAGE_SIZE = 40;

// Older browsers queued this form of ID before crypto.randomUUID was available.
export function validFeedbackId(id: unknown): id is string {
  return typeof id === "string" && (validSubmissionId(id) || /^submission-\d{13}-[a-z0-9]{1,10}$/.test(id));
}

function isStatus(value: unknown): value is Status {
  return value === "received" || value === "read" || value === "handled";
}

function inboxItem(record: Feedback) {
  const { id, rating, message, contact, createdAt, status, revision } = record;
  return {
    id,
    rating,
    message,
    contact,
    createdAt,
    status: isStatus(status) ? status : "received",
    revision: revision ?? 1,
    updatedAt: record.updatedAt ?? createdAt,
    updates: record.updates?.map(({ createdAt, message }) => ({ createdAt, message })),
  };
}

async function loadPage(cursor: string | undefined) {
  const page = await list({ prefix: PREFIX, limit: PAGE_SIZE, cursor });
  const items = [];
  // Only open the requested page of private letters, in small batches.
  for (let i = 0; i < page.blobs.length; i += 8) {
    const batch = await Promise.all(
      page.blobs.slice(i, i + 8).map(async ({ pathname }) => {
        const entry = await contributionStore.read<Feedback>(pathname);
        const value = entry?.value;
        if (
          value?.recordKind !== "feedback" ||
          !validFeedbackId(value.id) ||
          pathname !== `${PREFIX}${value.id}.json`
        )
          return null;
        return inboxItem(value);
      }),
    );
    for (const item of batch) if (item) items.push(item);
  }
  items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { items, cursor: page.hasMore ? page.cursor : null };
}

/** Invoked from the authenticated admin route. Letter bodies are never editable. */
export async function feedbackInbox(req: any, res: any) {
  try {
    if (req.method === "GET") {
      const cursor = req.query?.cursor;
      if (cursor !== undefined && (typeof cursor !== "string" || cursor.length > 2048))
        return sendJson(res, 400, { ok: false, code: "invalid_cursor" });
      return sendJson(res, 200, await loadPage(cursor || undefined));
    }
    if (req.method !== "POST") return sendJson(res, 405, { ok: false, code: "method_not_allowed" });
    const { id, status, expectedRevision } = bodyOf(req) ?? {};
    if (
      !validFeedbackId(id) ||
      !isStatus(status) ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 1
    )
      return sendJson(res, 400, { ok: false, code: "invalid_fields" });
    const path = `${PREFIX}${id}.json`;
    const entry = await contributionStore.read<Feedback>(path);
    if (!entry || entry.value.recordKind !== "feedback" || entry.value.id !== id)
      return sendJson(res, 404, { ok: false, code: "not_found" });
    const current = inboxItem(entry.value);
    if (current.revision !== expectedRevision)
      return sendJson(res, 409, { ok: false, code: "review_conflict" });
    if (current.status === status) return sendJson(res, 200, { ok: true, item: current });
    if (!entry.etag) throw new Error("missing_feedback_version");
    const next = { ...entry.value, status, updatedAt: new Date().toISOString(), revision: current.revision + 1 };
    if (!(await contributionStore.replace(path, next, entry.etag)))
      return sendJson(res, 409, { ok: false, code: "review_conflict" });
    return sendJson(res, 200, { ok: true, item: inboxItem(next) });
  } catch {
    return sendJson(res, 503, { ok: false, code: "unavailable" });
  }
}
