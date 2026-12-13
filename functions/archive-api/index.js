const http = require("node:http");
const crypto = require("node:crypto");
const tcb = require("@cloudbase/node-sdk");

const app = tcb.init();
const ENV_ID = process.env.ARCHIVE_ENV_ID || "";
const STORE_PREFIX = "300-traces";
const ARCHIVE_SCHEMA_VERSION = 1;
const SUBMISSION_COLLECTION = process.env.ARCHIVE_SUBMISSIONS_COLLECTION || "";
const FILE_SUBMISSION_SHARDS = 32;
const GLOBAL_ARCHIVE_API = process.env.ARCHIVE_GLOBAL_API_URL || "";
// The regional function must remain useful even when the optional PostgreSQL
// object credential is not enabled. The file adapter is deliberately the
// safe default; pg-object remains opt-in for a later, separately verified
// migration.
const LOCAL_SUBMISSIONS = process.env.ARCHIVE_LOCAL_SUBMISSIONS !== "false";
const STORAGE_MODE = process.env.ARCHIVE_STORAGE_MODE || "file";
const STORAGE_BUCKET = process.env.ARCHIVE_STORAGE_BUCKET || "archive-records";
const MAX_IMAGE_BYTES = 1_500_000;
const MAX_AUDIO_BYTES = 2_000_000;
const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,x-archive-admin-key,x-archive-ingest-key,x-archive-submission-id",
  "access-control-max-age": "86400",
};

function cloudPath(path) {
  return `${STORE_PREFIX}/${path.replace(/^\/+/, "")}`;
}

function fileId(path) {
  return `cloud://${ENV_ID}/${cloudPath(path)}`;
}

function sendJson(res, status, body) {
  res.writeHead(status, { ...CORS_HEADERS, "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function sendOptions(res) {
  res.writeHead(204, CORS_HEADERS);
  res.end();
}

function text(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validDate(value) {
  return /^2026-03-(1[6-9]|2[0-2])$/.test(value);
}

function validArchiveKey(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{16,80}$/.test(value);
}

function validSubmissionId(value) {
  return typeof value === "string" && /^[a-f0-9-]{20,80}$/i.test(value);
}

function submissionId(headers, input) {
  const candidate = headers["x-archive-submission-id"] || input.submissionId;
  return validSubmissionId(candidate) ? candidate : crypto.randomUUID();
}

function isAdmin(headers) {
  const value = headers["x-archive-admin-key"];
  return typeof value === "string" && Boolean(process.env.ARCHIVE_ADMIN_KEY) && value === process.env.ARCHIVE_ADMIN_KEY;
}

function readJsonBody(req) {
  if (Object.hasOwn(req, "_archiveBody")) return Promise.resolve(req._archiveBody);
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 3_500_000) req.destroy(new Error("payload too large"));
    });
    req.on("end", () => {
      if (!body) { req._archiveBody = {}; return resolve(req._archiveBody); }
      try { req._archiveBody = JSON.parse(body); } catch { req._archiveBody = {}; }
      resolve(req._archiveBody);
    });
    req.on("error", reject);
  });
}

function encodedObjectName(path) {
  return path.replace(/^\/+/, "").split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function storageObjectUrl(path) {
  return `https://${ENV_ID}.api.tcloudbasegateway.com/v1/storages/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodedObjectName(path)}`;
}

function storageListUrl() {
  return `https://${ENV_ID}.api.tcloudbasegateway.com/v1/storages/object/list/${encodeURIComponent(STORAGE_BUCKET)}`;
}

let storageTokenCache = { value: "", expiresAt: 0 };
let storageHealthError = "";
let sqlHealthError = "";
async function storageAccessToken() {
  if (storageTokenCache.value && storageTokenCache.expiresAt > Date.now() + 30_000) return storageTokenCache.value;
  const credential = await app.auth().getClientCredential();
  const value = typeof credential === "string" ? credential : credential?.access_token;
  if (typeof value !== "string" || !value) throw new Error("CloudBase storage credential unavailable");
  storageTokenCache = { value, expiresAt: Date.now() + 50 * 60 * 1000 };
  return value;
}

async function pgStorageRequest(method, path, init = {}) {
  const token = await storageAccessToken();
  const headers = new Headers(init.headers || {});
  headers.set("authorization", `Bearer ${token}`);
  headers.set("user-agent", "300-traces-archive/1");
  return fetch(path === "__list__" ? storageListUrl() : storageObjectUrl(path), { ...init, method, headers, signal: AbortSignal.timeout(8_000) });
}

async function readPgJson(path, fallback = null) {
  const response = await pgStorageRequest("GET", path);
  if (response.status === 404) return fallback;
  if (!response.ok) throw new Error(`CloudBase storage read failed: ${response.status}`);
  return JSON.parse(await response.text());
}

async function writePgBytes(path, bytes, contentType = "application/octet-stream") {
  const response = await pgStorageRequest("POST", path, {
    headers: { "content-type": contentType, "content-length": String(bytes.length), "x-upsert": "true" },
    body: bytes,
  });
  if (!response.ok) throw new Error(`CloudBase storage write failed: ${response.status}`);
  return response;
}

async function deletePgObject(path) {
  const response = await pgStorageRequest("DELETE", path);
  if (!response.ok && response.status !== 404) throw new Error(`CloudBase storage delete failed: ${response.status}`);
}

async function listPgObjects(prefix = "", limit = 1000) {
  const response = await pgStorageRequest("POST", "__list__", {
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prefix, limit, with_delimiter: false }),
  });
  if (!response.ok) {
    storageHealthError = `http-${response.status}`;
    throw new Error(`CloudBase storage list failed: ${response.status}`);
  }
  const body = await response.json();
  if (!body || !Array.isArray(body.objects)) throw new Error("CloudBase storage list response is invalid");
  return body;
}

function objectNameOf(item) {
  return typeof item?.name === "string" ? item.name : typeof item?.key === "string" ? item.key : typeof item?.Key === "string" ? item.Key : "";
}

async function listStoredJson(prefix) {
  if (STORAGE_MODE !== "pg-object") return [];
  const result = await listPgObjects(prefix, 1000);
  const names = result.objects.map(objectNameOf).filter((name) => name.endsWith(".json"));
  return (await Promise.all(names.map((name) => readPgJson(name)))).filter(Boolean);
}

async function pgStorageReady() {
  if (STORAGE_MODE !== "pg-object") return true;
  try { await listPgObjects("health/", 1); storageHealthError = ""; return true; } catch (error) {
    if (!storageHealthError) storageHealthError = error?.message?.includes("credential") ? "credential-unavailable" : "request-failed";
    return false;
  }
}

async function readJson(path, fallback = null) {
  if (STORAGE_MODE === "pg-object") {
    try { return await readPgJson(path, fallback); } catch { return fallback; }
  }
  try {
    const result = await app.downloadFile({ fileID: fileId(path) });
    return JSON.parse(Buffer.from(result.fileContent).toString("utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(path, value) {
  if (STORAGE_MODE === "pg-object") return writePgBytes(path, Buffer.from(JSON.stringify(value), "utf8"), "application/json; charset=utf-8");
  return app.uploadFile({
    cloudPath: cloudPath(path),
    fileContent: Buffer.from(JSON.stringify(value), "utf8"),
  });
}

async function deleteStoredFile(fileID, objectPath = "") {
  if (STORAGE_MODE === "pg-object") {
    const path = objectPath || (typeof fileID === "string" && fileID.startsWith("pg://") ? fileID.replace(`pg://${STORAGE_BUCKET}/`, "") : "");
    if (path) return deletePgObject(path);
    return;
  }
  if (fileID) await app.deleteFile({ fileList: [fileID] });
}

async function downloadStoredFile(fileID, objectPath = "") {
  if (STORAGE_MODE === "pg-object") {
    const path = objectPath || (typeof fileID === "string" && fileID.startsWith("pg://") ? fileID.replace(`pg://${STORAGE_BUCKET}/`, "") : "");
    if (!path) throw new Error("stored object path missing");
    const response = await pgStorageRequest("GET", path);
    if (!response.ok) throw new Error(`CloudBase storage media read failed: ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }
  const result = await app.downloadFile({ fileID });
  return Buffer.from(result.fileContent);
}

function submissionShard(id) {
  return crypto.createHash("sha1").update(String(id)).digest().readUInt32BE(0) % FILE_SUBMISSION_SHARDS;
}

function submissionShardPath(shard) {
  return `submission-shards/${String(shard).padStart(2, "0")}.json`;
}

async function readSubmissionShard(shard) {
  const stored = await readJson(submissionShardPath(shard), { version: 1, items: [] });
  return { version: 1, items: Array.isArray(stored?.items) ? stored.items : [] };
}

function submissionPath(status, id) {
  const folder = status === "approved" ? "approved" : status === "not-used" ? "not-used" : "pending";
  return `submissions/${folder}/${id}.json`;
}

async function writeFileSubmission(item) {
  const shard = submissionShard(item.id);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await readSubmissionShard(shard);
    const items = [...current.items.filter((entry) => entry.id !== item.id), item];
    await writeJson(submissionShardPath(shard), { version: 1, items });
    const verified = await readSubmissionShard(shard);
    if (verified.items.some((entry) => entry.id === item.id)) return;
  }
  throw new Error("submission shard write could not be verified");
}

async function readFileSubmissions() {
  if (STORAGE_MODE === "pg-object") {
    const legacy = await readJson("submissions.json", []);
    const legacyItems = Array.isArray(legacy) ? legacy : [];
    const stored = await Promise.all(["pending", "approved", "not-used"].map((status) => listStoredJson(`submissions/${status}/`)));
    const items = new Map(legacyItems.filter((item) => item?.id).map((item) => [item.id, item]));
    for (const group of stored) for (const item of group) if (item?.id) items.set(item.id, item);
    return [...items.values()];
  }
  const legacy = await readJson("submissions.json", []);
  const legacyItems = Array.isArray(legacy) ? legacy : [];
  const shards = await Promise.all(Array.from({ length: FILE_SUBMISSION_SHARDS }, (_, shard) => readSubmissionShard(shard)));
  const items = new Map();
  for (const item of legacyItems) if (item?.id) items.set(item.id, item);
  for (const shard of shards) for (const item of shard.items) if (item?.id) items.set(item.id, item);
  const storedIds = new Set(shards.flatMap((shard) => shard.items.map((item) => item.id)));
  for (const item of legacyItems) if (item?.id && !storedIds.has(item.id)) await writeFileSubmission(item);
  return [...items.values()];
}

async function readSubmissionCollection() {
  if (!SUBMISSION_COLLECTION) return { configured: false, items: [] };
  try {
    const database = app.database();
    try { await database.createCollection(SUBMISSION_COLLECTION); } catch { /* already exists or creation is not needed */ }
    const result = await database.collection(SUBMISSION_COLLECTION).limit(1000).get();
    return { configured: true, items: Array.isArray(result?.data) ? result.data : [] };
  } catch {
    return { configured: true, items: null };
  }
}

async function readSubmissions({ strict = false } = {}) {
  const collection = await readSubmissionCollection();
  if (!collection.configured) return readFileSubmissions();
  if (!collection.items) {
    if (strict) throw new Error("submission collection unavailable");
    return readFileSubmissions();
  }
  const legacy = await readJson("submissions.json", []);
  const legacyItems = Array.isArray(legacy) ? legacy : [];
  const databaseItems = collection.items;
  const database = app.database();
  const databaseIds = new Set(databaseItems.map((item) => item.id));
  for (const item of legacyItems) {
    if (!databaseIds.has(item.id)) {
      try { await database.collection(SUBMISSION_COLLECTION).doc(item.id).set(item); } catch { /* keep legacy fallback */ }
    }
  }
  const merged = new Map(legacyItems.map((item) => [item.id, item]));
  for (const item of databaseItems) merged.set(item.id, item);
  return [...merged.values()];
}

async function createSubmission(item) {
  if (SUBMISSION_COLLECTION) {
    try {
      await app.database().collection(SUBMISSION_COLLECTION).doc(item.id).set(item);
      return true;
    } catch {
      throw new Error("submission collection unavailable");
    }
  }
  if (STORAGE_MODE === "pg-object") {
    await writeJson(submissionPath("pending", item.id), item);
    return "pg-object";
  }
  await writeFileSubmission(item);
  return false;
}

async function updateSubmission(id, value, allItems) {
  if (SUBMISSION_COLLECTION) {
    try {
      await app.database().collection(SUBMISSION_COLLECTION).doc(id).update(value);
      return true;
    } catch {
      throw new Error("submission collection unavailable");
    }
  }
  if (STORAGE_MODE === "pg-object") {
    const updated = Array.isArray(allItems) ? allItems.find((item) => item.id === id) : null;
    if (!updated) throw new Error("submission not found");
    await writeJson(submissionPath(updated.status, id), updated);
    await deleteStoredFile(`pg://${STORAGE_BUCKET}/${submissionPath("pending", id)}`);
    return "pg-object";
  }
  const updated = Array.isArray(allItems) ? allItems.find((item) => item.id === id) : null;
  if (!updated) throw new Error("submission not found");
  await writeFileSubmission(updated);
  return false;
}

function publicTrace(item) {
  const { id, schemaVersion, recordKind, url, publishedAt, title, excerpt, createdAt, type, status } = item;
  return { id, schemaVersion, recordKind, url, publishedAt, title, excerpt, createdAt, type, status };
}

function publicEvent(item) {
  const { id, schemaVersion, recordKind, date, url, sourceLabel, title, excerpt, createdAt, status } = item;
  return { id, schemaVersion, recordKind: "event", date, url, sourceLabel: sourceLabel || "参与者投稿", title: title || url, excerpt: excerpt || "", createdAt, status };
}

function publicGuestbook(item) {
  const { id, schemaVersion, recordKind, message, name, url, title, excerpt, publishedAt, sourceLabel, createdAt, status } = item;
  return { id, schemaVersion, recordKind: "guestbook", message, ...(name ? { name } : {}), ...(url ? { url } : {}), ...(title ? { title } : {}), ...(excerpt ? { excerpt } : {}), ...(publishedAt ? { publishedAt } : {}), ...(sourceLabel ? { sourceLabel } : {}), createdAt, status };
}

function participantRecord(item) {
  const base = { id: item.id, recordKind: item.recordKind || "witness", createdAt: item.createdAt, status: item.status };
  if (item.recordKind === "guestbook") return { ...base, message: item.message || "", ...(item.name ? { name: item.name } : {}), ...(item.url ? { url: item.url } : {}), ...(item.title ? { title: item.title } : {}), ...(item.excerpt ? { excerpt: item.excerpt } : {}), ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}), ...(item.sourceLabel ? { sourceLabel: item.sourceLabel } : {}) };
  if (item.recordKind === "event") return { ...base, date: item.date || "", url: item.url || "", sourceLabel: item.sourceLabel || "", title: item.title || "", excerpt: item.excerpt || "", reason: item.reason || "" };
  return { ...base, url: item.url || "", ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}), title: item.title || "", excerpt: item.excerpt || "", reason: item.reason || "", ...(item.type ? { type: item.type } : {}) };
}

function normaliseReferenceUrl(value) {
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("unsupported protocol");
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.hash = "";
  parsed.pathname = parsed.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
  if ((parsed.protocol === "http:" && parsed.port === "80") || (parsed.protocol === "https:" && parsed.port === "443")) parsed.port = "";
  return parsed.toString();
}

function storageUnavailable(res) {
  return sendJson(res, 503, { error: "资料库暂时没有接住，请稍后再试。" });
}

async function forwardSubmission(item) {
  const response = await fetch(`${GLOBAL_ARCHIVE_API}/references`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-archive-ingest-key": process.env.ARCHIVE_ADMIN_KEY || "" },
    body: JSON.stringify({ submissionId: item.id, participantKey: item.participantKey, url: item.url, publishedAt: item.publishedAt, title: item.title, excerpt: item.excerpt, reason: item.reason, sourceRegion: "mainland" }),
    signal: AbortSignal.timeout(8_000),
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled as unavailable below */ }
  return { response, body };
}

async function forwardEventSubmission(item) {
  const response = await fetch(`${GLOBAL_ARCHIVE_API}/event-submissions`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-archive-ingest-key": process.env.ARCHIVE_ADMIN_KEY || "" },
    body: JSON.stringify({ submissionId: item.id, participantKey: item.participantKey, date: item.date, url: item.url, title: item.title, excerpt: item.excerpt, reason: item.reason, sourceRegion: "mainland" }),
    signal: AbortSignal.timeout(8_000),
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled as unavailable below */ }
  return { response, body };
}

async function forwardGuestbookSubmission(item) {
  const response = await fetch(`${GLOBAL_ARCHIVE_API}/guestbook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-archive-ingest-key": process.env.ARCHIVE_ADMIN_KEY || "" },
    body: JSON.stringify({ submissionId: item.id, participantKey: item.participantKey, message: item.message, name: item.name, sourceRegion: "mainland" }),
    signal: AbortSignal.timeout(8_000),
  });
  let body = {};
  try { body = await response.json(); } catch { /* handled as unavailable below */ }
  return { response, body };
}

async function readGlobalCommunity() {
  try {
    const response = await fetch(`${GLOBAL_ARCHIVE_API}/community`, { signal: AbortSignal.timeout(6_000) });
    const body = await response.json();
    return response.ok && Array.isArray(body?.traces) ? body : { traces: [], guestbook: [], events: [] };
  } catch {
    return { traces: [], guestbook: [], events: [] };
  }
}

async function globalArchiveReachable() {
  try {
    const response = await fetch(`${GLOBAL_ARCHIVE_API}/community`, { signal: AbortSignal.timeout(6_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function sqlAvailable() {
  try {
    const runSql = app.models && (app.models.$runSQLRaw || app.models.$runSQL);
    if (typeof runSql !== "function") return false;
    const result = await runSql.call(app.models, "SELECT 1 AS ok");
    sqlHealthError = "";
    return Boolean(result);
  } catch (error) {
    sqlHealthError = error?.code || (typeof error?.message === "string" && error.message.toLowerCase().includes("forbidden") ? "forbidden" : "query-failed");
    return false;
  }
}

function base64Data(value) {
  const match = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  return match ? { contentType: match[1], bytes: Buffer.from(match[2], "base64") } : null;
}

async function mediaResponse(res, kind) {
  const settings = await readJson("atmosphere.json", {});
  const item = settings && settings[kind];
  if (!item?.fileID && !item?.objectPath) return sendJson(res, 404, { error: "Not found" });
  try {
    const content = await downloadStoredFile(item.fileID, item.objectPath);
    res.writeHead(200, { ...CORS_HEADERS, "content-type": item.contentType, "cache-control": "public, max-age=300" });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: "Not found" });
  }
}

async function handleRequest(req, res) {
  const incoming = req.method === "POST" ? await readJsonBody(req) : {};
  const bridge = incoming && incoming.__archiveBridge === true ? incoming : null;
  const method = bridge?.method || req.method;
  const headers = { ...req.headers, ...(bridge?.headers && typeof bridge.headers === "object" ? bridge.headers : {}) };
  if (bridge) req._archiveBody = bridge.body && typeof bridge.body === "object" ? bridge.body : {};
  if (method === "OPTIONS") return sendOptions(res);
  const url = new URL(bridge?.path || req.url || "/", "http://127.0.0.1");
  const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";

  if (path === "/health") {
    const collection = await readSubmissionCollection();
    const storageReady = await pgStorageReady();
    const ready = storageReady && (!collection.configured || Array.isArray(collection.items));
    const sqlReady = await sqlAvailable();
    return sendJson(res, ready ? 200 : 503, { ok: ready, service: "300-traces-api", schemaVersion: ARCHIVE_SCHEMA_VERSION, storageMode: STORAGE_MODE, submissionStorage: STORAGE_MODE === "pg-object" ? (storageReady ? "pg-object" : "unavailable") : collection.configured ? (ready ? "collection" : "unavailable") : (LOCAL_SUBMISSIONS ? "sharded-file" : "global-forward"), storageFailure: storageHealthError || null, sqlAvailable: sqlReady, sqlFailure: sqlHealthError || null, globalArchiveReachable: await globalArchiveReachable() });
  }

  if (path === "/community" && method === "GET") {
    const snapshot = await readJson("community-snapshot.json", null);
    const needsLocalItems = !Array.isArray(snapshot?.traces) || !Array.isArray(snapshot?.events) || !Array.isArray(snapshot?.guestbook);
    const localItems = needsLocalItems && (LOCAL_SUBMISSIONS || SUBMISSION_COLLECTION || STORAGE_MODE === "pg-object") ? await readSubmissions() : [];
    const localTraces = Array.isArray(snapshot?.traces)
      ? snapshot.traces
      : localItems.filter((item) => item.status === "approved" && item.recordKind === "witness").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(publicTrace);
    const localEvents = Array.isArray(snapshot?.events)
      ? snapshot.events
      : localItems.filter((item) => item.status === "approved" && item.recordKind === "event").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(publicEvent);
    const localGuestbook = [];
    const merged = new Map(localTraces.map((item) => [item.url, item]));
    const eventMerged = new Map(localEvents.map((item) => [item.id, item]));
    const guestbookMerged = new Map(localGuestbook.map((item) => [item.id, item]));
    const global = await readGlobalCommunity();
    for (const item of global.traces) if (item?.url) merged.set(item.url, item);
    for (const item of global.events) if (item?.id && item?.url && item?.date) eventMerged.set(item.id, item);
    return sendJson(res, 200, { traces: [...merged.values()], guestbook: [], events: [...eventMerged.values()] });
  }

  if (path === "/feedback" && method === "POST") {
    const input = await readJsonBody(req);
    if (text(input.website, 120)) return sendJson(res, 202, { ok: true });
    const message = text(input.message, 1600);
    const contact = text(input.contact, 240);
    const rating = Math.round(Number(input.rating));
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return sendJson(res, 400, { error: "请先选一个星级。" });
    const item = { id: submissionId(headers, input), recordKind: "feedback", schemaVersion: ARCHIVE_SCHEMA_VERSION, sourceRegion: "mainland", rating, ...(message ? { message } : {}), ...(contact ? { contact } : {}), createdAt: new Date().toISOString(), status: "received" };
    if (!LOCAL_SUBMISSIONS && !SUBMISSION_COLLECTION && STORAGE_MODE !== "pg-object") {
      try { const forwarded = await fetch(`${GLOBAL_ARCHIVE_API}/feedback`, { method: "POST", headers: { "content-type": "application/json", "x-archive-submission-id": item.id }, body: JSON.stringify(item) }); return sendJson(res, forwarded.status, await forwarded.json()); } catch { return storageUnavailable(res); }
    }
    await createSubmission(item);
    return sendJson(res, 201, { ok: true, message: "反馈已经收到，不会公开显示。" });
  }

  if (path === "/references" && method === "POST") {
    return sendJson(res, 410, { error: "提交见证入口已经收起，请使用反馈入口。" });
    const input = await readJsonBody(req);
    if (text(input.website, 120)) return sendJson(res, 202, { ok: true, message: "这条参考已经被放进等待接住的地方。" });
    const rawUrl = text(input.url, 1000);
    const publishedAt = text(input.publishedAt, 10);
    const title = text(input.title, 160);
    const excerpt = text(input.excerpt, 500);
    const reason = text(input.reason, 600);
    let urlValue = "";
    try { urlValue = normaliseReferenceUrl(rawUrl); } catch { return sendJson(res, 400, { error: "请留下完整的文章链接。" }); }
    if (publishedAt && !validDate(publishedAt)) return sendJson(res, 400, { error: "如果留下日期，它需在 2026 年 3 月 16–22 日之间。" });
    const source = new URL(urlValue).hostname.replace(/^www\./, "");
    const id = submissionId(headers, input);
    const participantKey = validArchiveKey(input.participantKey) ? input.participantKey : undefined;
    const item = { id, recordKind: "guestbook", schemaVersion: ARCHIVE_SCHEMA_VERSION, sourceRegion: "mainland", ...(participantKey ? { participantKey } : {}), url: urlValue, ...(publishedAt ? { publishedAt } : {}), title: title || `未命名参考 · ${source}`, excerpt, reason, message: reason || excerpt || "参与者交来了一条参考。", sourceLabel: "参与者见证", createdAt: new Date().toISOString(), status: "approved" };
    if (!LOCAL_SUBMISSIONS && !SUBMISSION_COLLECTION && STORAGE_MODE !== "pg-object") {
      try {
        const forwarded = await forwardSubmission(item);
        if (forwarded.response.status === 409) return sendJson(res, 409, forwarded.body);
        if (!forwarded.response.ok) return storageUnavailable(res);
        return sendJson(res, 201, { ok: true, message: "这条参考已经出现在留言区，不会进入随机痕迹。" });
      } catch { return storageUnavailable(res); }
    }
    let submissions;
    try { submissions = await readSubmissions({ strict: true }); } catch { return storageUnavailable(res); }
    if (submissions.some((entry) => { const same = (() => { try { return normaliseReferenceUrl(entry.url) === urlValue; } catch { return entry.url === urlValue; } })(); return same && (entry.status === "pending" || entry.status === "approved"); })) return sendJson(res, 409, { error: "这条链接已经在档案里等待或被接住了。" });
    try { await createSubmission(item); } catch { return storageUnavailable(res); }
    return sendJson(res, 201, { ok: true, message: "这条参考已经出现在留言区，不会进入随机痕迹。" });
  }

  if (path === "/event-submissions" && method === "POST") {
    const input = await readJsonBody(req);
    if (text(input.website, 120)) return sendJson(res, 202, { ok: true, message: "这条事件已经被放进等待接住的地方。" });
    const date = text(input.date, 10);
    if (!validDate(date)) return sendJson(res, 400, { error: "请选择 2026 年 3 月 16–22 日中的一天。" });
    const rawUrl = text(input.url, 1000);
    let urlValue = "";
    try { urlValue = normaliseReferenceUrl(rawUrl); } catch { return sendJson(res, 400, { error: "请留下完整的事件来源链接。" }); }
    const sourceLabel = new URL(urlValue).hostname.replace(/^www\./, "");
    const title = text(input.title, 160);
    const excerpt = text(input.excerpt, 500);
    const reason = text(input.reason, 600);
    const id = submissionId(headers, input);
    const participantKey = validArchiveKey(input.participantKey) ? input.participantKey : undefined;
    const item = { id, recordKind: "event", schemaVersion: ARCHIVE_SCHEMA_VERSION, sourceRegion: "mainland", ...(participantKey ? { participantKey } : {}), date, url: urlValue, sourceLabel, title: title || `未命名当天事件 · ${sourceLabel}`, excerpt, reason, createdAt: new Date().toISOString(), status: "pending" };
    if (!LOCAL_SUBMISSIONS && !SUBMISSION_COLLECTION && STORAGE_MODE !== "pg-object") {
      try {
        const forwarded = await forwardEventSubmission(item);
        if (forwarded.response.status === 409) return sendJson(res, 409, forwarded.body);
        if (!forwarded.response.ok) return storageUnavailable(res);
        return sendJson(res, 201, { ok: true, message: "这条事件已经被放进等待接住的地方。" });
      } catch { return storageUnavailable(res); }
    }
    let submissions;
    try { submissions = await readSubmissions({ strict: true }); } catch { return storageUnavailable(res); }
    if (submissions.some((entry) => entry.recordKind === "event" && entry.date === date && entry.url === urlValue && (entry.status === "pending" || entry.status === "approved"))) return sendJson(res, 409, { error: "这条当天事件已经在等待或被接住了。" });
    try { await createSubmission(item); } catch { return storageUnavailable(res); }
    return sendJson(res, 201, { ok: true, message: "这条事件已经收到，正在等待审核。" });
  }

  if (path === "/guestbook" && method === "POST") {
    const feedbackInput = await readJsonBody(req);
    try {
      const response = await fetch(`${GLOBAL_ARCHIVE_API}/guestbook`, { method: "POST", headers: { "content-type": "application/json", "x-archive-submission-id": submissionId(headers, feedbackInput) }, body: JSON.stringify(feedbackInput) });
      return sendJson(res, response.status, await response.json());
    } catch { return storageUnavailable(res); }
    /* Legacy guestbook logic below is unreachable. */
    const input = await readJsonBody(req);
    if (text(input.website, 120)) return sendJson(res, 202, { ok: true, message: "这句话已经被放进等待接住的地方。" });
    const message = text(input.message, 500);
    const name = text(input.name, 60);
    if (!message) return sendJson(res, 400, { error: "请先留下一句话。" });
    const id = submissionId(headers, input);
    const participantKey = validArchiveKey(input.participantKey) ? input.participantKey : undefined;
    const item = { id, recordKind: "guestbook", schemaVersion: ARCHIVE_SCHEMA_VERSION, sourceRegion: "mainland", ...(participantKey ? { participantKey } : {}), message, ...(name ? { name } : {}), createdAt: new Date().toISOString(), status: "approved" };
    if (!LOCAL_SUBMISSIONS && !SUBMISSION_COLLECTION && STORAGE_MODE !== "pg-object") {
      try {
        const forwarded = await forwardGuestbookSubmission(item);
        if (forwarded.response.status === 409) return sendJson(res, 409, forwarded.body);
        if (!forwarded.response.ok) return storageUnavailable(res);
        return sendJson(res, 201, { ok: true, message: "这句话已经出现在留言区。" });
      } catch { return storageUnavailable(res); }
    }
    let submissions;
    try { submissions = await readSubmissions({ strict: true }); } catch { return storageUnavailable(res); }
    if (submissions.some((entry) => entry.recordKind === "guestbook" && entry.message === message && (entry.status === "pending" || entry.status === "approved"))) return sendJson(res, 409, { error: "这句话已经在等待或被接住了。" });
    try { await createSubmission(item); } catch { return storageUnavailable(res); }
    return sendJson(res, 201, { ok: true, message: "这句话已经出现在留言区。" });
  }

  if (path === "/participant-export" && method === "POST") {
    const input = await readJsonBody(req);
    const key = input.key;
    if (!validArchiveKey(key)) return sendJson(res, 400, { error: "阅读凭证无效。" });
    if (!LOCAL_SUBMISSIONS && !SUBMISSION_COLLECTION && STORAGE_MODE !== "pg-object") {
      try {
        const response = await fetch(`${GLOBAL_ARCHIVE_API}/participant-export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }), signal: AbortSignal.timeout(8_000) });
        const body = await response.json();
        return sendJson(res, response.status, body);
      } catch { return storageUnavailable(res); }
    }
    let submissions;
    try { submissions = await readSubmissions({ strict: true }); } catch { return storageUnavailable(res); }
    const records = submissions.filter((item) => item.participantKey === key).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-500).map(participantRecord);
    return sendJson(res, 200, { schemaVersion: 1, exportedAt: new Date().toISOString(), project: "300 traces / 300条痕迹", scope: "participant-self-export", privacy: "Only records linked to this anonymous reading pass are included. The pass itself, anyone else’s records and private media bytes are excluded.", records });
  }

  if (path === "/progress" && method === "POST") {
    const input = await readJsonBody(req);
    if (!validArchiveKey(input.key)) return sendJson(res, 400, { error: "阅读凭证无效。" });
    const progressPath = `progress/${input.key}.json`;
    const saved = await readJson(progressPath, { ids: [] });
    if (input.action === "read") return sendJson(res, 200, { ids: Array.isArray(saved.ids) ? saved.ids : [] });
    const incoming = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id) => typeof id === "string" && /^[\w-]{1,80}$/.test(id)))].slice(0, 500) : [];
    const ids = [...new Set([...(Array.isArray(saved.ids) ? saved.ids : []), ...incoming])].slice(0, 500);
    await writeJson(progressPath, { ids, updatedAt: new Date().toISOString() });
    return sendJson(res, 200, { ids });
  }

  if (path === "/site-settings") {
    if (method === "GET") return sendJson(res, 200, await readJson("site-settings.json", {}));
    if (method !== "POST" || !isAdmin(headers)) return sendJson(res, 401, { error: "这里需要你的审核钥匙。" });
    const input = await readJsonBody(req);
    const normaliseCopy = (value) => Object.fromEntries(Object.entries(value && typeof value === "object" ? value : {}).filter(([key]) => /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(key)).map(([key, entry]) => [key, text(entry, 600)]));
    const opacity = Number(input.backgroundOpacity);
    const vimeoUrl = text(input.vimeoUrl, 300);
    const zhihuVideoUrl = text(input.zhihuVideoUrl, 500);
    const settings = {
      zh: normaliseCopy(input.zh),
      en: normaliseCopy(input.en),
      vimeoUrl: (() => { try { const parsed = new URL(vimeoUrl); return parsed.protocol === "https:" && /(^|\.)vimeo\.com$/i.test(parsed.hostname) ? parsed.toString() : ""; } catch { return ""; } })(),
      zhihuVideoUrl: (() => { try { const parsed = new URL(zhihuVideoUrl); return parsed.protocol === "https:" && /(^|\.)zhihu\.com$/i.test(parsed.hostname) && /\/(?:video|zvideo)(?:\/|$)/i.test(parsed.pathname) ? parsed.toString() : ""; } catch { return ""; } })(),
      backgroundOpacity: Number.isFinite(opacity) ? Math.max(0, Math.min(0.35, opacity)) : 0.15,
    };
    await writeJson("site-settings.json", settings);
    return sendJson(res, 200, settings);
  }

  if (path === "/atmosphere") {
    const stored = await readJson("atmosphere.json", {});
    if (method === "GET") return sendJson(res, 200, { image: stored.image ? "/api/media?kind=image" : null, audio: stored.audio ? "/api/media?kind=audio" : null });
    if (method !== "POST" || !isAdmin(headers)) return sendJson(res, 401, { error: "这里需要你的审核钥匙。" });
    const input = await readJsonBody(req);
    const kind = input.kind === "audio" ? "audio" : "image";
    if (input.remove === true) {
      if (stored[kind]?.fileID || stored[kind]?.objectPath) await deleteStoredFile(stored[kind].fileID, stored[kind].objectPath);
      delete stored[kind];
      await writeJson("atmosphere.json", stored);
      return sendJson(res, 200, { ok: true });
    }
    const parsed = base64Data(text(input.dataUrl, kind === "audio" ? 2_800_000 : 2_100_000));
    const permitted = kind === "image" ? /^image\/(jpeg|png|webp)$/ : /^audio\/(mpeg|wav|ogg|mp4)$/;
    const limit = kind === "image" ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
    if (!parsed || !permitted.test(parsed.contentType) || parsed.bytes.length > limit) return sendJson(res, 400, { error: kind === "image" ? "图片限 JPG、PNG、WebP，且不超过 1.5 MB。" : "音频限 MP3、WAV、OGG、M4A，且不超过 2 MB。" });
    if (stored[kind]?.fileID || stored[kind]?.objectPath) await deleteStoredFile(stored[kind].fileID, stored[kind].objectPath);
    const extension = parsed.contentType.split("/")[1] === "mpeg" ? "mp3" : parsed.contentType.split("/")[1];
    const objectPath = `atmosphere/${kind}.${extension}`;
    if (STORAGE_MODE === "pg-object") await writePgBytes(objectPath, parsed.bytes, parsed.contentType);
    else {
      const uploaded = await app.uploadFile({ cloudPath: cloudPath(objectPath), fileContent: parsed.bytes, contentType: parsed.contentType });
      stored[kind] = { fileID: uploaded.fileID, contentType: parsed.contentType };
    }
    if (STORAGE_MODE === "pg-object") stored[kind] = { fileID: `pg://${STORAGE_BUCKET}/${objectPath}`, objectPath, contentType: parsed.contentType };
    await writeJson("atmosphere.json", stored);
    return sendJson(res, 200, { ok: true });
  }

  if (path === "/media" && method === "GET") return mediaResponse(res, url.searchParams.get("kind") === "audio" ? "audio" : "image");

  if (path === "/admin") {
    if (!isAdmin(headers)) return sendJson(res, 401, { error: "审核钥匙不正确。" });
    let submissions;
    try { submissions = await readSubmissions({ strict: true }); } catch { return storageUnavailable(res); }
    if (method === "GET") return sendJson(res, 200, { submissions: submissions.filter((item) => item.status === "pending").sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
    if (method !== "POST") return sendJson(res, 405, { error: "只允许审核动作。" });
    const input = await readJsonBody(req);
    const index = submissions.findIndex((item) => item.id === input.id && item.status === "pending");
    if (index < 0 || (input.action !== "approve" && input.action !== "decline")) return sendJson(res, 404, { error: "没有找到这条等待中的参考。" });
    const nextType = input.type === "idea" || input.type === "answer" ? input.type : "article";
    submissions[index] = { ...submissions[index], ...(submissions[index].recordKind === "event" ? {} : { type: nextType }), status: input.action === "approve" ? "approved" : "not-used" };
    try { await updateSubmission(input.id, { ...(submissions[index].recordKind === "event" ? {} : { type: submissions[index].type }), status: submissions[index].status, updatedAt: new Date().toISOString() }, submissions); } catch { return storageUnavailable(res); }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: "Not found" });
}

const server = http.createServer((req, res) => {
  void handleRequest(req, res).catch((error) => {
    console.error(error);
    sendJson(res, 500, { error: "暂时没有接住，请稍后再试。" });
  });
});

if (require.main === module) server.listen(9000, "0.0.0.0");
exports.main = handleRequest;
