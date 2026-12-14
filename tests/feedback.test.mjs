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
