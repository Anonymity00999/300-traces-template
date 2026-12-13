// Legacy adapter, deliberately opt-in. The static reader must not load the
// CloudBase SDK or route through it unless a deployment explicitly requests it.
const environmentId = import.meta.env.VITE_USE_CLOUDBASE_BRIDGE === "true"
  ? import.meta.env.VITE_CLOUDBASE_ENV_ID || ""
  : "";

type CloudbaseApp = {
  callFunction: (input: { name: string; data: unknown }) => Promise<{ result?: unknown }>;
};

declare global {
  interface Window {
    cloudbase?: { init: (input: { env: string }) => CloudbaseApp };
  }
}

let cloudbaseApp: CloudbaseApp | null = null;
let sdkLoading: Promise<void> | null = null;
// CloudBase cold starts and mainland mobile networks can both exceed a few
// seconds. Writes should have enough time to reach the regional function;
// the UI still has a local pending queue if the route really is unavailable.
const CLOUD_REQUEST_TIMEOUT_MS = 8000;

function withTimeout<T>(promise: Promise<T>, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), CLOUD_REQUEST_TIMEOUT_MS);
    promise.then((value) => { window.clearTimeout(timer); resolve(value); }, (error) => { window.clearTimeout(timer); reject(error); });
  });
}

function loadSdk() {
  if (window.cloudbase) return Promise.resolve();
  if (sdkLoading) return sdkLoading;
  sdkLoading = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-cloudbase-sdk]");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("CloudBase client did not load")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://static.cloudbase.net/cloudbase-js-sdk/2.28.8/cloudbase.full.js";
    script.async = true;
    script.dataset.cloudbaseSdk = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("CloudBase client did not load"));
    document.head.appendChild(script);
  });
  return sdkLoading;
}

async function app() {
  if (!environmentId) return null;
  await withTimeout(loadSdk(), "CloudBase client timed out");
  if (!window.cloudbase) throw new Error("CloudBase client did not load");
  cloudbaseApp ||= window.cloudbase.init({ env: environmentId });
  // The archive API is invoked as a public regional adapter. Do not require
  // CloudBase anonymous auth here: an environment may intentionally leave
  // that auth method disabled, and the adapter itself already returns a
  // controlled failure for the global fallback to handle.
  return cloudbaseApp;
}

function jsonBody(value: BodyInit | null | undefined) {
  if (typeof value !== "string") return {};
  try { return JSON.parse(value); } catch { return {}; }
}

function responseFrom(result: unknown) {
  const payload = result && typeof result === "object" ? result as Record<string, unknown> : { data: result };
  const status = typeof payload.status === "number" ? payload.status : 200;
  const body = "body" in payload ? payload.body : payload;
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export async function cloudbaseRequest(path: string, init: RequestInit = {}) {
  const client = await app();
  if (!client) throw new Error("CloudBase is not configured");
  const rawPath = path.startsWith("cloudbase://archive-api/") ? path.replace("cloudbase://archive-api", "") : path;
  const url = new URL(rawPath, "https://archive.local");
  const headers = new Headers(init.headers || {});
  const result = await client.callFunction({
    name: "archive-api",
    data: {
      __archiveBridge: true,
      path: `${url.pathname}${url.search}`,
      method: (init.method || "GET").toUpperCase(),
      headers: Object.fromEntries(headers.entries()),
      body: jsonBody(init.body),
    },
  });
  return responseFrom(result.result);
}

if (environmentId) {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!rawUrl.startsWith("cloudbase://archive-api/")) return nativeFetch(input, init);
    try {
      const headers = init.headers || (input instanceof Request ? input.headers : undefined);
      return await cloudbaseRequest(rawUrl, { ...init, headers });
    } catch (error) {
      return new Response(JSON.stringify({ error: "暂时没有接住，请稍后再试。" }), { status: 503, headers: { "content-type": "application/json" } });
    }
  };
}
