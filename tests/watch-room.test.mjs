import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Run the production handler against a private in-memory store, never a live room.
const data = new Map();
let lists, writes, reads;
const resetCounts = () => { lists = writes = reads = 0; };
globalThis.roomFixture = {
  async put(path, body, options) {
    writes++;
    assert.equal(options.access, "private");
    data.set(path, { body, uploadedAt: new Date() });
  },
  async get(path, options) {
    reads++;
    assert.equal(options.access, "private");
    const found = data.get(path);
    return found ? { statusCode: 200, stream: new Response(found.body).body } : null;
  },
  async list({ prefix, limit, cursor }) {
    lists++;
    assert.match(prefix, /^watch-rooms\/[A-Z0-9]+\/$/);
    const rows = [...data].filter(([path]) => path.startsWith(prefix));
    const offset = Number(cursor || 0);
    const blobs = rows.slice(offset, offset + limit).map(([pathname, { uploadedAt }]) => ({ pathname, uploadedAt }));
    return { blobs, hasMore: rows.length > offset + limit, cursor: String(offset + limit) };
  },
  async del(paths) {
    for (const path of [paths].flat()) data.delete(path);
  },
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@vercel/blob") {
      const source = "export const { put, get, list, del } = globalThis.roomFixture;";
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) };
    }
    return next(specifier === "./_archive.js" ? "./_archive.ts" : specifier, context);
  },
});
const { default: handle } = await import("../api/community.ts");
hooks.deregister();

async function request(room, body) {
  resetCounts();
  const res = {
    status(code) { this.code = code; return this; },
    setHeader(name, value) { this[name] = value; return this; },
    send(raw) { this.payload = JSON.parse(raw); },
  };
  await handle({ method: body ? "POST" : "GET", query: { watchRoom: "1", room }, body }, res);
  assert.equal(res["cache-control"], "no-store");
  return res;
}

test("room reads use a single listing and never return another participant’s posting token", async () => {
  const joined = await request("SEA1", { action: "join", nickname: "A" });
  assert.equal(joined.code, 201);
  assert.deepEqual([lists, writes], [1, 1]);
  const { participantId, viewerId } = joined.payload;
  assert.notEqual(viewerId, participantId);
  assert.equal(joined.payload.participants[0].id, viewerId);
  const sent = await request("SEA1", { action: "message", participantId, message: "hello" });
  assert.equal(sent.code, 201);
  assert.deepEqual([lists, writes], [1, 1]);
  assert.equal(sent.payload.messages[0].participantId, viewerId);
  const view = await request("SEA1");
  assert.deepEqual([lists, writes], [1, 0]);
  assert.equal(view.payload.messages[0].message, "hello");
  assert.ok(!JSON.stringify(view.payload).includes(participantId));
  assert.deepEqual((await request("SEA2")).payload.messages, []);
  assert.equal((await request("SEA1", { action: "message", participantId: viewerId, message: "hello" })).code, 404);
  assert.deepEqual([lists, writes], [0, 0]);
  const path = "watch-rooms/SEA1/participants/" + participantId + ".json";
  const person = JSON.parse(data.get(path).body);
  person.lastSeenAt = new Date(Date.now() - 31 * 60000).toISOString();
  data.get(path).body = JSON.stringify(person);
  await request("SEA1", { action: "message", participantId, message: "later" });
  assert.deepEqual([lists, writes], [1, 2]);
  await request("SEA1", { action: "leave", participantId });
  assert.deepEqual([lists, writes], [0, 0]);
  assert.ok(!data.has(path));
});

test("a refresh loads at most 80 messages and applies retention while reading", async () => {
  const now = Date.now();
  for (let i = 0; i < 202; i++) {
    const uploadedAt = new Date(now - (i === 201 ? 25 * 3600000 : i * 1000));
    const body = JSON.stringify({
      id: String(i), createdAt: uploadedAt.toISOString(), message: "Message " + i,
      nickname: "Reader", participantId: "private-session", privateNote: "omitted",
    });
    data.set("watch-rooms/TEST/messages/" + i + ".json", { body, uploadedAt });
  }
  const result = await request("TEST");
  assert.deepEqual([lists, writes, reads], [1, 0, 80]);
  assert.equal(result.payload.messages.length, 80);
  assert.equal(result.payload.messages.at(-1).message, "Message 0");
  assert.doesNotMatch(JSON.stringify(result.payload), /private-session|omitted/);
  assert.equal([...data.keys()].filter(path => path.startsWith("watch-rooms/TEST/")).length, 200);
});
