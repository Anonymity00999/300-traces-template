import test from "node:test";
import assert from "node:assert/strict";
import { admin, submit, key, fakeBlob } from "./feedback-fixture.mjs";
const review = { "x-archive-admin-key": key };
const letter = { rating: "4", contact: "private@example.invalid", message: "My private letter" };

async function http(handler, method, headers, body, query = {}) {
  const res = {
    status(value) {
      this.code = value;
      return this;
    },
    setHeader(name, value) {
      this[name] = value;
      return this;
    },
    send(value) {
      this.body = JSON.parse(value);
    },
  };
  await handler({ method, headers, body, query }, res);
  assert.match(res["cache-control"], /no-store/);
  return res;
}
const deliver = (id, body = letter) => http(submit, "POST", { "x-archive-submission-id": id }, body);
const inbox = (cursor, headers = review) => http(admin, "GET", headers, undefined, { feedback: "1", cursor });
const update = (body, headers = review) => http(admin, "POST", headers, body, { feedback: "1" });
test.beforeEach(() => {
  fakeBlob.data.clear();
  fakeBlob.reads = 0;
  fakeBlob.fail = false;
});

test("private feedback receives a stable receipt only after a successful write", async () => {
  const id = crypto.randomUUID();
  const results = await Promise.all([deliver(id), deliver(id)]);
  assert.deepEqual(results.map((r) => r.code).sort(), [200, 201]);
  assert.equal(fakeBlob.data.size, 1);
  assert.equal(results[0].body.createdAt, results[1].body.createdAt);
  for (const { body } of results) {
    assert.equal(body.ok, true);
    assert.equal(body.id, id);
    assert.ok(Number.isFinite(Date.parse(body.createdAt)));
    assert.doesNotMatch(JSON.stringify(body), /My private letter|private@example|rating|revision|status/);
  }
  const conflict = await deliver(id, { ...letter, message: "different" });
  assert.equal(conflict.code, 409);
  assert.equal(conflict.body.id, undefined);
  assert.equal((await inbox()).body.items[0].message, letter.message);
  assert.equal((await deliver("submission-1777777777777-old123")).code, 201);
});

test("failed or invalid submissions return no receipt and persist no letter", async () => {
  for (const [body, status] of [
    [{ rating: 6 }, 400],
    [{ ...letter, website: "bot" }, 202],
    [{ ...letter, message: "a".repeat(1601) }, 400],
    [{ ...letter, message: {} }, 400],
    [{ rating: "1.2" }, 400],
  ]) {
    const response = await deliver(crypto.randomUUID(), body);
    assert.equal(response.code, status);
    assert.equal(response.body.id, undefined);
    assert.notEqual(response.body.ok, true);
  }
  fakeBlob.fail = true;
  const response = await deliver(crypto.randomUUID());
  assert.equal(response.code, 503);
  assert.deepEqual(response.body, { ok: false, code: "unavailable" });
  assert.equal(fakeBlob.data.size, 0);
});

test("only administrators can view or edit letters, and listing is paginated", async () => {
  for (let i = 0; i < 41; i++) await deliver(crypto.randomUUID());
  assert.equal((await inbox(undefined, {})).code, 401);
  assert.equal(
    (await update({ status: "handled" }, { "x-archive-admin-key": crypto.randomUUID() })).code,
    401,
  );
  assert.equal((await http(submit, "GET", {})).code, 405);
  assert.equal(fakeBlob.reads, 0);
  const first = (await inbox()).body;
  assert.equal(first.items.length, 40);
  assert.equal(fakeBlob.reads, 40);
  const second = (await inbox(first.cursor)).body;
  assert.equal(second.items.length, 1);
  assert.equal(second.cursor, null);
  assert.equal(new Set([...first.items, ...second.items].map((item) => item.id)).size, 41);
});

test("legacy letters can be managed without overwriting their text or losing concurrent changes", async () => {
  const id = crypto.randomUUID();
  const createdAt = "2026-08-24T12:34:56.000Z";
  const previous = { ...letter, rating: 4, id, createdAt, recordKind: "feedback", status: "received" };
  fakeBlob.data.set(`feedback/${id}.json`, { body: JSON.stringify(previous), etag: "legacy" });
  const [item] = (await inbox()).body.items;
  assert.equal(item.revision, 1);
  assert.equal((await update({ id, status: "delete", expectedRevision: 1 })).code, 400);
  const actions = await Promise.all(
    ["read", "handled"].map((status) => update({ id, status, expectedRevision: 1, message: "not an edit" })),
  );
  assert.deepEqual(actions.map((r) => r.code).sort(), [200, 409]);
  const saved = (await inbox()).body.items[0];
  assert.equal(saved.revision, 2);
  assert.equal(saved.message, previous.message);
  assert.equal(saved.contact, previous.contact);
  assert.equal(saved.createdAt, previous.createdAt);
  assert.equal((await update({ id, status: "received", expectedRevision: 1 })).code, 409);
  assert.equal((await deliver(id)).body.createdAt, createdAt);
  assert.deepEqual((await inbox()).body.items[0], saved);
  assert.equal((await update({ id, status: "received", expectedRevision: 2 })).body.item.revision, 3);
});

test("private receipt permits status and append only, survives a lost acknowledgement and reopens the inbox", async () => {
  const { feedbackKeyId } = await import("../server/feedback-progress.ts");
  const receiptKey = crypto.randomUUID().replaceAll("-", "");
  const id = feedbackKeyId(receiptKey);
  const post = (body) => http(submit, "POST", {}, body);
  const track = { action: "status", receiptKey };
  assert.equal((await deliver(crypto.randomUUID(), { ...letter, receiptKey })).code, 400);
  assert.equal((await post({ ...track, receiptKey: id.slice(-8) })).code, 400);
  assert.equal((await post({ ...track, receiptKey: id })).code, 404);
  assert.equal((await deliver(id, { ...letter, receiptKey })).body.trackable, true);
  assert.ok(!fakeBlob.data.get("feedback/" + id + ".json").body.includes(receiptKey));
  assert.equal((await post(track)).body.status, "received");
  assert.equal((await update({ id, status: "read", expectedRevision: 1 })).code, 200);
  assert.equal((await post(track)).body.status, "read");
  assert.equal((await update({ id, status: "handled", expectedRevision: 2 })).code, 200);
  assert.equal((await post(track)).body.status, "handled");

  const follow = {
    ...track,
    action: "followUp",
    message: "New milestone",
    updateId: crypto.randomUUID().replaceAll("-", ""),
  };
  assert.equal((await post({ ...follow, message: "  " })).code, 400);
  fakeBlob.fail = true;
  assert.equal((await post(follow)).code, 503);
  fakeBlob.fail = false;
  assert.equal((await post(track)).body.status, "handled");
  const { body: ack } = await post(follow);
  assert.equal(ack.status, "received");
  assert.equal(ack.updates, 1);
  assert.equal(ack.updateId, follow.updateId);
  assert.equal((await update({ id, status: "handled", expectedRevision: 3 })).code, 409);
  assert.equal((await update({ id, status: "read", expectedRevision: 4 })).code, 200);
  assert.equal((await post(follow)).body.status, "read");
  assert.equal((await post({ ...follow, message: "different" })).code, 409);
  const after = (await post(track)).body;
  assert.equal(after.updates, 1);
  assert.deepEqual(Object.keys(after).sort(), ["code", "createdAt", "ok", "status", "updatedAt", "updates"]);
  const [only] = (await inbox()).body.items;
  assert.equal(only.updates[0].message, follow.message);
  assert.equal(only.message, letter.message);
  assert.equal(only.rating, 4);
  assert.equal(only.revision, 5);
  assert.ok(!JSON.stringify(only).includes(receiptKey));
  assert.equal(fakeBlob.data.size, 1);
});

test("older letters cannot be claimed by a new query key", async () => {
  const { feedbackKeyId } = await import("../server/feedback-progress.ts");
  const receiptKey = crypto.randomUUID().replaceAll("-", "");
  const id = feedbackKeyId(receiptKey);
  assert.equal((await deliver(id)).code, 201);
  assert.equal((await deliver(id, { ...letter, receiptKey })).code, 409);
  assert.equal((await http(submit, "POST", {}, { action: "status", receiptKey })).code, 404);
});

const randomId = () => crypto.randomUUID().replaceAll("-", "");
const post = (body, headers = {}) => http(submit, "POST", headers, body);
const letters = participantKey => post({ action: "letters", participantKey });

test("one pass restores a feedback-only visit and authorises status and follow-up without exposing text or keys", async () => {
  const participantKey = randomId(), other = randomId(), id = randomId();
  const path = "feedback/" + id + ".json";
  const track = { action: "status", participantKey, id };
  const follow = { ...track, action: "followUp", message: "An update", updateId: randomId() };
  const lists = fakeBlob.lists;
  const { default: progress } = await import("../api/progress.ts");
  const sync = body => http(progress, "POST", {}, { key: participantKey, ...body });
  assert.deepEqual((await letters(participantKey)).body, { ok: true, items: [] });
  assert.equal(fakeBlob.data.size, 0);
  const result = await deliver(id, { ...letter, participantKey });
  assert.equal(result.code, 201);
  assert.equal(result.body.trackable, true);
  const stored = JSON.parse(fakeBlob.data.get(path).body);
  assert.match(stored.passDigest, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(stored).includes(participantKey));
  assert.doesNotMatch(JSON.stringify(result.body), /passDigest|participantKey|receiptKey|My private letter|private@/);
  const pointer = { id, createdAt: result.body.createdAt };
  const original = await sync({ action: "read" });
  assert.equal(original.body.found, true);
  assert.deepEqual(original.body.ids, []);
  assert.equal(original.body.letters, undefined);
  const injected = await sync({ letters: [{ ...pointer, id: randomId() }], ids: ["read-one"] });
  assert.deepEqual(injected.body.ids, ["read-one"]);
  assert.equal(injected.body.letters, undefined);
  const before = fakeBlob.version;
  assert.deepEqual((await letters(participantKey)).body, { ok: true, items: [pointer] });
  assert.deepEqual((await letters(other)).body.items, []);
  assert.equal((await letters(id.slice(-8))).code, 400);
  assert.equal((await post({ ...track, participantKey: other })).code, 404);
  assert.equal((await post({ ...follow, participantKey: other })).code, 404);
  assert.equal((await post({ ...track, participantKey: undefined })).code, 400);
  assert.equal((await post({ ...track, id: id.slice(-8) })).code, 400);
  assert.equal((await post({ ...track, receiptKey: randomId() })).code, 400);
  assert.equal((await post(track)).body.status, "received");
  assert.equal((await deliver(id, { ...letter, participantKey: other })).code, 409);
  assert.equal((await deliver(id, letter)).code, 409);
  assert.equal((await deliver(id, { ...letter, participantKey })).code, 200);
  assert.equal(fakeBlob.version, before, "status and duplicate requests must not create extra writes");
  assert.equal(fakeBlob.lists, lists, "no listing is needed for recovery or follow-up");
  const reviewed = await update({ id, status: "handled", expectedRevision: 1 });
  assert.equal(reviewed.code, 200);
  assert.doesNotMatch(JSON.stringify(reviewed.body), /passDigest|participantKey|receiptKey/);
  assert.equal((await post(track)).body.status, "handled");
  const next = await post(follow);
  assert.equal(next.body.status, "received");
  assert.equal(next.body.updates, 1);
  assert.equal(next.body.updateId, follow.updateId);
  assert.doesNotMatch(JSON.stringify(next.body), /An update|My private letter|private@|passDigest|participantKey/);
  assert.equal((await post(follow)).body.updates, 1);
  const [item] = (await inbox()).body.items;
  assert.equal(item.updates[0].message, follow.message);
  assert.ok(!JSON.stringify(item).includes(participantKey));
  assert.doesNotMatch(JSON.stringify(item), /passDigest|participantKey|receiptKey/);
});

test("a pass letter can never be claimed by presenting an old-style receipt key or an ambiguous identity", async () => {
  const { feedbackKeyId } = await import("../server/feedback-progress.ts");
  const participantKey = randomId(), receiptKey = randomId(), id = feedbackKeyId(receiptKey);
  assert.equal((await deliver(id, { ...letter, participantKey, receiptKey })).code, 400);
  assert.equal((await deliver(id, { ...letter, participantKey: id })).code, 400);
  assert.equal((await deliver(id, { ...letter, participantKey: "invalid" })).code, 400);
  assert.equal((await deliver(crypto.randomUUID(), { ...letter, participantKey })).code, 400);
  assert.equal(fakeBlob.data.size, 0);
  assert.equal((await deliver(id, { ...letter, participantKey })).code, 201);
  assert.equal((await post({ action: "status", receiptKey })).code, 404);
  assert.equal((await post({ action: "linkLetter", participantKey: randomId(), receiptKey })).code, 404);
  assert.equal((await deliver(id, { ...letter, receiptKey })).code, 409);
});

test("a legacy letter links once with its original secret, preserving admin state and old clients", async () => {
  const { feedbackKeyId } = await import("../server/feedback-progress.ts");
  const participantKey = randomId(), other = randomId(), receiptKey = randomId(), id = feedbackKeyId(receiptKey);
  const body = { ...letter, receiptKey };
  const link = { action: "linkLetter", participantKey, receiptKey };
  const result = await deliver(id, body);
  await update({ id, status: "read", expectedRevision: 1 });
  assert.equal((await post({ ...link, receiptKey: id.slice(-8) })).code, 400);
  assert.equal((await post({ ...link, receiptKey: id })).code, 404);
  assert.equal((await post({ action: "status", participantKey, id })).code, 404);
  assert.deepEqual((await letters(participantKey)).body.items, []);
  const [first, second] = await Promise.all([post(link), post(link)]);
  for (const ack of [first, second]) {
    assert.equal(ack.code, 200);
    assert.deepEqual(ack.body, { ok: true, id, createdAt: result.body.createdAt });
  }
  const before = fakeBlob.version;
  assert.equal((await post(link)).code, 200);
  assert.equal((await post({ ...link, participantKey: other })).code, 409);
  assert.equal((await post({ action: "status", participantKey: other, id })).code, 404);
  assert.deepEqual((await letters(other)).body.items, []);
  assert.equal((await post({ action: "status", participantKey, id })).body.status, "read");
  assert.equal((await post({ action: "status", receiptKey })).body.status, "read");
  assert.equal((await deliver(id, body)).code, 200);
  assert.equal(fakeBlob.version, before);
  assert.deepEqual((await letters(participantKey)).body.items, [{ id, createdAt: result.body.createdAt }]);
  assert.equal((await update({ id, status: "handled", expectedRevision: 2 })).code, 200);
  assert.equal((await post({ action: "status", participantKey, id })).body.status, "handled");
  const stored = fakeBlob.data.get("feedback/" + id + ".json").body;
  for (const secret of [participantKey, receiptKey]) assert.ok(!stored.includes(secret));
});

test("registration after a partial write is retried without duplicating a letter or losing reading progress", async () => {
  const { contributionStore } = await import("../server/contribution-blob.ts");
  const participantKey = randomId(), id = randomId(), body = { ...letter, participantKey };
  const path = "progress/" + participantKey + ".json";
  const create = contributionStore.create;
  try {
    contributionStore.create = (name, value) => {
      if (name === path) throw Error("offline");
      return create(name, value);
    };
    const partial = await deliver(id, body);
    assert.equal(partial.code, 503);
    assert.equal(partial.body.id, undefined);
    assert.equal(fakeBlob.data.size, 1);
    assert.equal((await deliver(id, { ...body, participantKey: randomId() })).code, 409);
  } finally {
    contributionStore.create = create;
  }
  const receipt = await deliver(id, body);
  assert.equal(receipt.code, 200);
  assert.equal(receipt.body.duplicate, true);
  assert.equal(fakeBlob.data.size, 2);
  assert.deepEqual((await letters(participantKey)).body.items, [{ id, createdAt: receipt.body.createdAt }]);
});

test("status and list reads have a separate bounded budget from sending a letter", async () => {
  const participantKey = randomId(), id = randomId();
  const headers = { "x-real-ip": "192.0.2.11" };
  assert.equal((await deliver(id, { ...letter, participantKey })).code, 201);
  for (let n = 0; n < 60; n++) {
    const query = n % 2 ? { action: "status", participantKey, id } : { action: "letters", participantKey };
    assert.equal((await post(query, headers)).code, 200);
  }
  assert.equal((await post({ action: "letters", participantKey }, headers)).code, 429);
  const follow = { action: "followUp", id, participantKey, message: "progress", updateId: randomId() };
  assert.equal((await post(follow, headers)).code, 200);
});
