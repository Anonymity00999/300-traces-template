import { apiAbsolutePath, apiPath } from "./api-base";
import type { TraceType } from "./data/trace-types";

export type CommunityTrace = {
  id: string;
  schemaVersion?: number;
  recordKind?: "witness";
  url: string;
  publishedAt?: string;
  title: string;
  excerpt: string;
  reason?: string;
  createdAt: string;
  type?: TraceType;
  status: "approved";
};

export type CommunityGuestbook = {
  id: string;
  schemaVersion?: number;
  recordKind: "guestbook";
  message: string;
  name?: string;
  url?: string;
  title?: string;
  excerpt?: string;
  publishedAt?: string;
  sourceLabel?: string;
  createdAt: string;
  status: "approved";
};

export type CommunityMedia = {
  id: string;
  schemaVersion?: number;
  recordKind: "media";
  kind: "image" | "audio";
  url: string;
  publishedAt?: string;
  title?: string;
  caption?: string;
  name?: string;
  createdAt: string;
  status: "approved";
};

export type CommunityEvent = {
  id: string;
  schemaVersion?: number;
  recordKind: "event";
  date: string;
  url: string;
  sourceLabel?: string;
  title: string;
  excerpt: string;
  createdAt: string;
  status: "approved";
};

export type CommunityPayload = {
  traces?: CommunityTrace[];
  guestbook?: CommunityGuestbook[];
  media?: CommunityMedia[];
  events?: CommunityEvent[];
};

export const IS_MAINLAND_BUILD = Boolean(import.meta.env.VITE_MAINLAND_ONLY);
const configuredApiBase = (import.meta.env.VITE_ARCHIVE_API_BASE || "").replace(/\/+$/, "");
const REQUEST_TIMEOUT_MS = 15_000;

// Fetch resolves at the headers. Wait for EOF on a copy so the caller still
// receives the original Response, including its URL, headers and unread body.
// A partial 2xx acknowledgement must never remove a queued submission.
async function completeApiResponse(input: RequestInfo | URL, init: RequestInit, signal: AbortSignal) {
  const response = await fetch(input, { ...init, signal });
  if (!response.body || /^(audio|video|image)\//i.test(response.headers.get("content-type") ?? "")) return response;

  const reader = response.clone().body!.getReader();
  const cancelBody = () => {
    // Cancel both branches, including streams supplied by a fetch adapter.
    void reader.cancel(signal.reason).catch(() => undefined);
    void response.body?.cancel(signal.reason).catch(() => undefined);
  };
  if (signal.aborted) cancelBody();
  else signal.addEventListener("abort", cancelBody, { once: true });
  try {
    while (!(await reader.read()).done) {
      // Drain incrementally without building a second contiguous buffer.
    }
    return response;
  } finally {
    signal.removeEventListener("abort", cancelBody);
    reader.releaseLock();
  }
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}) {
  const caller = init.signal;
  if (caller?.aborted) throw caller.reason ?? new DOMException("Request cancelled", "AbortError");
  const controller = new AbortController();
  // Reject even if an adapter takes extra time to propagate cancellation.
  let cancel!: (reason: unknown) => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = (reason) => {
      reject(reason);
      controller.abort(reason);
    };
  });
  const abortFromCaller = () => cancel(caller?.reason ?? new DOMException("Request cancelled", "AbortError"));
  caller?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = window.setTimeout(
    () => cancel(new DOMException("Archive request timed out", "TimeoutError")),
    REQUEST_TIMEOUT_MS,
  );
  try {
    return await Promise.race([completeApiResponse(input, init, controller.signal), cancelled]);
  } finally {
    window.clearTimeout(timeout);
    caller?.removeEventListener("abort", abortFromCaller);
  }
}

/** One explicit API boundary. Provider choice belongs in deployment config. */
function archiveEndpoint(path: string) {
  return apiPath(path);
}

export async function archiveRequestWithEndpoint(path: string, init: RequestInit = {}) {
  const endpoint = archiveEndpoint(path);
  const response = await fetchWithTimeout(endpoint, init);
  return { response, endpoint };
}

export async function archiveRequest(path: string, init: RequestInit = {}) {
  return (await archiveRequestWithEndpoint(path, init)).response;
}

export function resolveMediaPath(value: string, endpoint: string) {
  if (/^https?:\/\//i.test(value)) return value;
  if (endpoint.startsWith("cloudbase://")) return apiPath(value);
  if (configuredApiBase) return apiAbsolutePath(value, `${configuredApiBase}/`);
  return apiAbsolutePath(value);
}

export async function readCommunity(etag?: string): Promise<{ payload?: CommunityPayload; etag?: string; endpoint?: string; notModified?: boolean }> {
  const headers = etag ? { "if-none-match": etag } : undefined;
  const endpoint = archiveEndpoint("/api/community");
  const result = await fetchWithTimeout(endpoint, { ...(headers ? { headers } : {}), cache: "default" });
  if (result.status === 304) return { etag, endpoint, notModified: true };
  if (result.ok) return { payload: await result.json() as CommunityPayload, etag: result.headers.get("etag") || undefined, endpoint };
  return { endpoint };
}
