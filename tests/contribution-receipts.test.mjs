import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fakeBlob } from "./feedback-fixture.mjs";
const { default: handle } = await import("../api/references.ts");
const { contributionStore } = await import("../server/contribution-blob.ts");
const { createContributionService } = await import("../server/contribution-service.ts");
const service = createContributionService(contributionStore);
const story = {
  date: "2026-03-17",
  url: "https://example.org/march",
  name: "Anonymous",
  title: "Morning",
  excerpt: "Private draft",
};
async function post(body, id) {
  const res = {
    status(value) {
      this.code = value;
      return this;
    },
    setHeader(key, value) {
      this[key] = value;
      return this;
    },
    send(raw) {
      this.payload = JSON.parse(raw);
    },
  };
  await handle(
    {
      method: "POST",
      query: { contributions: "1" },
      body,
      headers: id ? { "x-archive-submission-id": id } : {},
    },
    res,
  );
  return res;
}
const submit = (participantKey, id = randomUUID()) => post({ ...story, participantKey }, id);
const check = (participantKey, localIds = []) => post({ action: "receipts", participantKey, localIds });

test("recent submission checks work with only the reading pass, without leaking text, keys or other readers", async () => {
  const key = randomUUID(),
    other = randomUUID(),
    id = randomUUID();
  assert.equal((await submit(key, id)).code, 201);
  const writes = fakeBlob.version;
  assert.equal((await submit(key, id)).payload.duplicate, true);
  const response = await check(key);
  assert.equal(response.code, 200);
  assert.equal(response["cache-control"], "private, no-store");
  const [entry] = response.payload.items;
  assert.deepEqual(Object.keys(entry).sort(), ["createdAt", "date", "id", "revision", "status"]);
  assert.equal(entry.id, id);
  assert.equal(entry.status, "pending");
  assert.deepEqual((await check(other, [id])).payload.items, []);
  assert.equal((await check(id.slice(-8))).code, 400);
  assert.equal((await check(key, [id.slice(-8)])).code, 400);
  assert.equal(fakeBlob.version, writes);
  const keys = [...fakeBlob.data.keys()].filter((path) => path.startsWith("contributions/v1/receipts/"));
  assert.ok(keys.length > 0 && keys.every((key) => /\/[a-f0-9]{64}\.json$/.test(key)));
});

test("old submissions can use same-browser hints with the correct pass and no broad listing", async () => {
  const participantKey = randomUUID(),
    id = randomUUID();
  await service.submit(id, { ...story, participantKey });
  assert.deepEqual((await check(participantKey)).payload.items, []);
  const before = fakeBlob.reads;
  const result = await check(participantKey, [id, id]);
  assert.equal(fakeBlob.reads - before, 2);
  assert.equal(result.payload.items.length, 1);
  assert.equal(result.payload.items[0].id, id);
  assert.equal((await check(participantKey, Array(6).fill(id))).code, 400);
});

test("concurrent submissions retain the most recent five, and read-only checks do not drain submission limits", async () => {
  const key = randomUUID();
  for (let i = 0; i < 7; i++) assert.equal((await check(key)).code, 200);
  const replies = await Promise.all(Array.from({ length: 6 }, () => submit(key)));
  assert.ok(replies.every((response) => response.code === 201));
  const expected = replies
    .map((item) => item.payload)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, 5)
    .map((item) => item.id);
  assert.deepEqual(
    (await check(key)).payload.items.map((item) => item.id),
    expected,
  );
});

test("failed publication cannot announce selection or withdrawal until the exact revision is visible", async () => {
  const key = randomUUID(),
    id = randomUUID();
  await submit(key, id);
  const index = "contributions/v1/public.json";
  const status = async () => (await check(key)).payload.items[0].status;
  const review = async (action, expectedRevision) => {
    const params = { id, action, expectedRevision, actionId: randomUUID(), participantKey: randomUUID() };
    const interrupted = createContributionService({
      ...contributionStore,
      async replace(path, value, etag) {
        if (path === index) throw new Error("index write interrupted");
        return contributionStore.replace(path, value, etag);
      },
    });
    await assert.rejects(() => interrupted.review(params), /index write interrupted/);
    assert.equal(await status(), "unconfirmed");
    await service.review(params);
  };
  await review("approve", 1);
  assert.equal(await status(), "approved");
  await review("decline", 2);
  assert.equal(await status(), "not-used");
});

test("an interrupted private receipt write leaves a retryable original with no duplicate", async () => {
  const key = randomUUID(),
    id = randomUUID();
  const create = contributionStore.create;
  try {
    contributionStore.create = (path, value) => {
      if (path.startsWith("contributions/v1/receipts/")) throw new Error("write interrupted");
      return create(path, value);
    };
    const missed = await submit(key, id);
    assert.equal(missed.code, 503);
    assert.equal(missed.payload.ok, false);
  } finally {
    contributionStore.create = create;
  }
  const retry = await submit(key, id);
  assert.equal(retry.code, 200);
  assert.equal(retry.payload.duplicate, true);
  assert.deepEqual(
    (await check(key)).payload.items.map((item) => item.id),
    [id],
  );
});

test("film note needs only a title, stays private until approved and disappears on withdrawal", async () => {
  const key = randomUUID(), id = randomUUID();
  const input = { participantKey: key, kind: "film", title: "  Ocean  ", name: "R", excerpt: "The lights came on." };
  const mine = async () => (await check(key)).payload.items.find(item => item.id === id);
  const visible = async () => (await service.publicList()).items.find(item => item.id === id);
  assert.equal((await post(input, id)).code, 201);
  assert.equal((await post(input, id)).payload.duplicate, true);
  assert.equal((await submit(key, id)).code, 409);
  assert.equal((await mine()).kind, "film");
  assert.equal((await mine()).status, "pending");
  assert.equal(await visible(), undefined);
  const result = await service.review({
    id, action: "approve", actionId: randomUUID(), expectedRevision: 1, titleEn: "At sea",
  });
  assert.equal(result.publicPath, "/?publication=" + id + "-2#film-notes");
  const published = await visible();
  assert.equal(published.title, "Ocean");
  assert.equal(published.titleEn, "At sea");
  assert.equal(published.kind, "film");
  assert.equal(published.url, "");
  assert.equal(published.date, "");
  assert.ok(!JSON.stringify(published).includes(key));
  assert.equal((await mine()).status, "approved");
  assert.equal((await service.indexedRecords(key)).find(row => row.id === id).title, "Ocean");
  assert.deepEqual(await service.indexedRecords(randomUUID()), []);
  await service.review({id, action: "decline", actionId: randomUUID(), expectedRevision: 2});
  assert.equal((await mine()).status, "not-used");
  assert.equal(await visible(), undefined);
});

test("a film note cannot silently convert a story, or publish a blank title or stray link", async () => {
  const base = { kind: "film", title: "Film" };
  for (const change of [{ title: "  " }, { title: "Z".repeat(161) }, { url: story.url }, { date: story.date }, { kind: "other" }]) {
    const r = await post({ ...base, ...change, participantKey: randomUUID() }, randomUUID());
    assert.equal(r.code, 400);
  }
});
