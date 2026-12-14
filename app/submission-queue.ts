import { newRecordId } from "./record-id";
export type SubmissionBody = Record<string, unknown>;

export type QueuedSubmission = {
  id: string;
  path: string;
  body: SubmissionBody;
  createdAt: string;
  attempts: number;
  // Keep the original owner of an offline retry even if the active pass changes.
  feedbackOwner?: string;
  status: "queued" | "sending" | "retry_wait" | "failed_permanent";
};

const DATABASE_NAME = "300-traces-archive";
const DATABASE_VERSION = 1;
const STORE_NAME = "submission-queue";

function database(): Promise<IDBDatabase> {
  if (typeof window === "undefined" || !window.indexedDB) return Promise.reject(new Error("IndexedDB unavailable"));
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB could not open"));
  });
}

async function queueTransaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      // A successful request can still roll back before its transaction commits.
      transaction.onabort = () => reject(transaction.error || new Error("Submission queue transaction aborted"));
      const request = run(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

export async function queueSubmission(
  path: string, body: SubmissionBody, id = newRecordId(), feedbackOwner?: string,
): Promise<QueuedSubmission> {
  const record: QueuedSubmission = {
    id, path, body, createdAt: new Date().toISOString(), attempts: 0, status: "queued",
    ...(feedbackOwner ? { feedbackOwner } : {}),
  };
  await updateSubmission(record);
  return record;
}

export async function listQueuedSubmissions(): Promise<QueuedSubmission[]> {
  const records = await queueTransaction<QueuedSubmission[]>("readonly", (store) => store.getAll());
  return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function updateSubmission(record: QueuedSubmission) {
  await queueTransaction("readwrite", (store) => store.put(record));
}

export async function removeQueuedSubmission(id: string) {
  await queueTransaction("readwrite", (store) => store.delete(id));
}

export function withSubmissionId(id: string, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers || {});
  headers.set("x-archive-submission-id", id);
  return { ...init, headers };
}

export function retryableResponse(response: Response) {
  return response.status === 408 || response.status === 425 || response.status === 429 || response.status >= 500;
}

export async function flushQueuedSubmissions(send: (record: QueuedSubmission) => Promise<Response>): Promise<{ sent: number; retrying: number; failed: number }> {
  const records = await listQueuedSubmissions();
  const result = { sent: 0, retrying: 0, failed: 0 };
  for (const record of records) {
    if (record.status === "failed_permanent") continue;
    const sending = { ...record, status: "sending" as const, attempts: record.attempts + 1 };
    await updateSubmission(sending);
    try {
      const response = await send(sending);
      if (response.ok || (response.status === 409 && record.path !== "/api/guestbook")) {
        await removeQueuedSubmission(record.id);
        result.sent += 1;
      } else if (retryableResponse(response)) {
        await updateSubmission({ ...sending, status: "retry_wait" });
        result.retrying += 1;
      } else {
        await updateSubmission({ ...sending, status: "failed_permanent" });
        result.failed += 1;
      }
    } catch {
      await updateSubmission({ ...sending, status: "retry_wait" });
      result.retrying += 1;
    }
  }
  return result;
}
