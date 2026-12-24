import { createHash } from "node:crypto";
import { del, list } from "@vercel/blob";
import { WATCH_ROOM_ENABLED } from "../app/watch-room-availability.js";
import { listJson, readJson, rebuildPublicCommunityIndex, sendJson, text, type PublicCommunityIndex, validPublicCommunityIndex, writeJson } from "./_archive.js";

type CommunityTrace = { id: string; schemaVersion?: number; recordKind?: "witness"; url: string; publishedAt?: string; title: string; excerpt: string; createdAt: string; type?: "idea" | "article" | "answer"; status: "approved" };
type CommunityGuestbook = { id: string; schemaVersion?: number; recordKind: "guestbook"; message: string; name?: string; url?: string; title?: string; excerpt?: string; publishedAt?: string; sourceLabel?: string; createdAt: string; status: "approved" };
type CommunityEvent = { id: string; schemaVersion?: number; recordKind: "event"; date: string; url: string; sourceLabel?: string; title: string; excerpt: string; createdAt: string; status: "approved" };
type CommunityMedia = { id: string; schemaVersion?: number; recordKind: "media"; kind: "image" | "audio"; url: string; publishedAt?: string; title?: string; caption?: string; name?: string; createdAt: string; status: "approved" };

type WatchParticipant = { id: string; nickname: string; videoUrl?: string; joinedAt: string; lastSeenAt: string };
type WatchMessage = { id: string; participantId: string; nickname: string; message: string; createdAt: string };
type WatchBlob = { pathname: string; uploadedAt: Date };

const WATCH_ROOM_MAX_AGE = 24 * 60 * 60 * 1000;
const WATCH_PARTICIPANT_MAX_AGE = 12 * 60 * 60 * 1000;
const WATCH_ACTIVITY_INTERVAL = 30 * 60 * 1000;
const WATCH_MAX_MESSAGES = 200;
const WATCH_MAX_PARTICIPANTS = 40;
const watchRate = new Map<string, { startedAt: number; count: number }>();

function watchRoomCode(value: unknown) {
  const room = text(value, 12).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{4,12}$/.test(room) ? room : "";
}

function watchParticipantId(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{12,80}$/.test(value) ? value : "";
}

function watchExternalUrl(value: unknown) {
  const raw = text(value, 500);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch { return ""; }
}

function watchClientKey(req: any) {
  const forwarded = req.headers?.["x-forwarded-for"];
  return typeof forwarded === "string" ? forwarded.split(",")[0].trim().slice(0, 80) : "unknown";
}

function watchRateLimited(req: any) {
  const now = Date.now();
  const key = watchClientKey(req);
  const previous = watchRate.get(key);
  if (!previous || now - previous.startedAt > 10 * 60 * 1000) {
    watchRate.set(key, { startedAt: now, count: 1 });
    return false;
  }
  previous.count += 1;
  return previous.count > 120;
}

// The participant token is private to the sender. The room gets display IDs only.
function displayId(id: string) {
  return createHash("sha256").update("watch-room:" + id).digest("hex").slice(0, 24);
}

async function readWatchItems<T>(blobs: WatchBlob[]) {
  const items: T[] = [];
  for (let i = 0; i < blobs.length; i += 12) {
    const batch = await Promise.all(blobs.slice(i, i + 12).map(({ pathname }) => readJson<T>(pathname)));
    for (const item of batch) if (item) items.push(item);
  }
  return items;
}

async function watchRoomPayload(room: string) {
  // One room-scoped listing serves both retention and display. Messages never
  // change after creation, so only the most recent 80 need their bodies read.
  const prefix = `watch-rooms/${room}/`;
  const now = Date.now();
  const participants: WatchBlob[] = [];
  const messages: WatchBlob[] = [];
  const expired: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, limit: 1000, cursor });
    for (const blob of page.blobs) {
      if (blob.pathname.startsWith(prefix + "participants/")) participants.push(blob);
      else if (blob.pathname.startsWith(prefix + "messages/")) {
        if (now - blob.uploadedAt.getTime() > WATCH_ROOM_MAX_AGE) expired.push(blob.pathname);
        else messages.push(blob);
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  messages.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
  expired.push(...messages.slice(WATCH_MAX_MESSAGES).map(blob => blob.pathname));
  const people = await readWatchItems<WatchParticipant>(participants);
  const recent = await readWatchItems<WatchMessage>(messages.slice(0, 80));
  const orderedParticipants = people
    .filter(item => {
      if (!watchParticipantId(item.id) || !item.nickname) return false;
      if (now - Date.parse(item.lastSeenAt) <= WATCH_PARTICIPANT_MAX_AGE) return true;
      expired.push(prefix + "participants/" + item.id + ".json");
      return false;
    })
    .sort((a, b) => a.nickname.localeCompare(b.nickname, "zh-Hans"))
    .slice(0, WATCH_MAX_PARTICIPANTS)
    .map(({ id, nickname, videoUrl, joinedAt }) => ({ id: displayId(id), nickname, ...(videoUrl ? { videoUrl } : {}), joinedAt }));
  const orderedMessages = recent
    .filter(item => item.id && item.message && item.participantId && now - Date.parse(item.createdAt) <= WATCH_ROOM_MAX_AGE)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ id, participantId, nickname, message, createdAt }) => ({ id, participantId: displayId(participantId), nickname, message, createdAt }));
  if (expired.length) await del(expired).catch(() => undefined);
  return { room, participants: orderedParticipants, messages: orderedMessages, retentionHours: 24 };
}

async function watchRoomHandler(req: any, res: any) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (watchRateLimited(req)) { res.setHeader("retry-after", "600"); return sendJson(res, 429, { error: "这个房间需要安静一会儿，再继续进入。" }); }
  const input = req.method === "POST" && req.body && typeof req.body === "object" ? req.body : {};
  const room = watchRoomCode(req.query?.room || input.room);
  if (!room) return sendJson(res, 400, { error: "请留下 4–12 位房间码。" });
  res.setHeader("cache-control", "no-store");
  try {
    if (req.method === "GET") return sendJson(res, 200, await watchRoomPayload(room));
    if (req.method !== "POST") return sendJson(res, 405, { error: "这个房间只接住进入、留言和离开。" });
    const action = input.action === "message" || input.action === "leave" ? input.action : "join";
    const id = action === "join" ? crypto.randomUUID().replace(/-/g, "") : watchParticipantId(input.participantId);
    if (!id) return sendJson(res, 400, { error: "请重新进入房间。" });
    const participantPath = `watch-rooms/${room}/participants/${id}.json`;
    if (action === "leave") {
      await del(participantPath).catch(() => undefined);
      return sendJson(res, 200, { ok: true, room });
    }
    const nickname = text(input.nickname, 40).replace(/[<>]/g, "");
    if (action === "join") {
      if (!nickname) return sendJson(res, 400, { error: "请留下一个昵称。" });
      const now = new Date().toISOString();
      const videoUrl = watchExternalUrl(input.videoUrl);
      await writeJson(participantPath, { id, nickname, ...(videoUrl ? { videoUrl } : {}), joinedAt: now, lastSeenAt: now });
      return sendJson(res, 201, { ok: true, participantId: id, viewerId: displayId(id), ...(await watchRoomPayload(room)) });
    }
    const message = text(input.message, 280).replace(/[<>]/g, "");
    if (!message) return sendJson(res, 400, { error: "请先写下一句话。" });
    const existing = await readJson<WatchParticipant>(participantPath);
    const now = new Date().toISOString();
    if (!existing || existing.id !== id || Date.now() - Date.parse(existing.lastSeenAt) > WATCH_PARTICIPANT_MAX_AGE)
      return sendJson(res, 404, { error: "这枚参与凭证已经离开房间，请重新进入。" });
    if (Date.now() - Date.parse(existing.lastSeenAt) >= WATCH_ACTIVITY_INTERVAL)
      await writeJson(participantPath, { ...existing, lastSeenAt: now });
    const messageId = crypto.randomUUID().replace(/-/g, "");
    await writeJson(`watch-rooms/${room}/messages/${messageId}.json`, { id: messageId, participantId: id, nickname: existing.nickname, message, createdAt: now });
    return sendJson(res, 201, { ok: true, ...(await watchRoomPayload(room)) });
  } catch {
    return sendJson(res, 503, { error: "这个临时房间暂时没有接住，请稍后再试。" });
  }
}

// The dormant route precedes health, validation, authentication and all storage.
// Keep the previous implementation above for the isolated regression fixture.
function isWatchRoom(req: any) {
  if (Object.prototype.hasOwnProperty.call(req.query ?? {}, "watchRoom")) return true;
  for (const raw of [req.url, req.originalUrl]) {
    if (typeof raw !== "string") continue;
    try {
      const url = new URL(raw, "https://localhost/");
      if (url.searchParams.has("watchRoom") || /^\/api\/watch-room(?:\/|$)/i.test(decodeURIComponent(url.pathname))) return true;
    } catch { /* the router handles malformed URLs */ }
  }
  return false;
}

export default async function handler(req: any, res: any) {
  res.setHeader("cache-control", "no-store");
  if (isWatchRoom(req)) {
    if (req.method === "OPTIONS") return sendJson(res, 204, {});
    if (!WATCH_ROOM_ENABLED) return sendJson(res, 403, { ok: false, code: "watch_room_inactive" });
    return watchRoomHandler(req, res);
  }
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "GET") return sendJson(res, 405, { error: "只允许读取已经接住的资料。" });
  if (req.query?.health === "1") {
    res.setHeader("cache-control", "no-store");
    return sendJson(res, 200, { ok: true, service: "300-traces-global", archiveSchemaVersion: 1, apiRevision: "source-unified-2026-09-15", publicReader: "ready", checkedAt: new Date().toISOString() });
  }
  // The public index is a small, sanitised read model. Let the edge and Blob
  // cache hold it briefly so each visible reader does not wake the store.
  res.setHeader("cache-control", "public, max-age=0, s-maxage=120, stale-while-revalidate=600");
  let index = await readJson<PublicCommunityIndex>("public/community-index.json", { useCache: true });
  if (!validPublicCommunityIndex(index)) {
    try { index = await rebuildPublicCommunityIndex(); } catch {
      const items = await listJson<CommunityTrace | CommunityGuestbook | CommunityEvent | CommunityMedia>("submissions/approved/");
      const traces = items.filter((item): item is CommunityTrace => (item.recordKind === "witness" || !item.recordKind) && Boolean((item as CommunityTrace).url)).map(({ id, schemaVersion, recordKind, url, publishedAt, title, excerpt, createdAt, type, status }) => ({ id, schemaVersion, recordKind: recordKind || "witness", url, publishedAt, title: title || url, excerpt: excerpt || "", createdAt, type, status }));
      const guestbook: CommunityGuestbook[] = [];
      const events = items.filter((item): item is CommunityEvent => item.recordKind === "event" && Boolean((item as CommunityEvent).date) && Boolean((item as CommunityEvent).url)).map(({ id, schemaVersion, recordKind, date, url, sourceLabel, title, excerpt, createdAt, status }) => ({ id, schemaVersion, recordKind, date, url, sourceLabel: sourceLabel || "参与者投稿", title: title || url, excerpt: excerpt || "", createdAt, status }));
      const media = items.filter((item): item is CommunityMedia & { media: { pathname: string } } => item.recordKind === "media" && Boolean((item as any).media?.pathname)).map(({ id, schemaVersion, recordKind, kind, publishedAt, title, caption, name, createdAt, status }) => ({ id, schemaVersion, recordKind, kind, url: `/api/media-submission?id=${encodeURIComponent(id)}`, ...(publishedAt ? { publishedAt } : {}), ...(title ? { title } : {}), ...(caption ? { caption } : {}), ...(name ? { name } : {}), createdAt, status }));
      return sendJson(res, 200, { version: 1, updatedAt: new Date().toISOString(), traces, guestbook, events, media });
    }
  }
  const publicIndex = { ...index, guestbook: [] as CommunityGuestbook[] };
  const etag = `"community-${publicIndex.updatedAt}-${publicIndex.traces.length}-0-${publicIndex.events.length}-${publicIndex.media.length}"`;
  res.setHeader("etag", etag);
  const incomingTag = req.headers?.["if-none-match"];
  if (incomingTag === etag) return res.status(304).send("");
  return sendJson(res, 200, publicIndex);
}
