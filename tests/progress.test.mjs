import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Exercise the production handlers in memory, without a network or credentials.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@vercel/blob") {
      const source = 'export function get(){throw Error("unexpected storage call")} export { get as list, get as put }; export class BlobPreconditionFailedError extends Error {}';
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(source) };
    }
    return next(/^\.{1,2}\/.*\.js$/.test(specifier) ? specifier.slice(0, -3) + ".ts" : specifier, context);
  },
});
const { createProgressService } = await import("../server/progress-service.ts");
const { contributionHandler } = await import("../server/contribution-handlers.ts");
const { contributionStore } = await import("../server/contribution-blob.ts");
hooks.deregister();

const key = "example-pass-for-progress";
const path = `progress/${key}.json`;
const first = "2026-03-16T08:00:00.000Z";
const last = "2026-03-22T08:00:00.000Z";
const opened = (time) => ({ firstOpenedAt: time, lastOpenedAt: time });

function memoryStore() {
  const records = new Map();
  let revision = 0;
  function write(name, value) {
    records.set(name, { value: structuredClone(value), etag: String(++revision) });
    return true;
  }
  return {
    records,
    reads: 0,
    conflicts: 0,
    async read(name) {
      this.reads++;
      return structuredClone(records.get(name) ?? null);
    },
    async create(name, value) {
      if (records.has(name)) {
        this.conflicts++;
        return false;
      }
      return write(name, value);
    },
    async replace(name, value, etag) {
      if (records.get(name)?.etag !== etag) {
        this.conflicts++;
        return false;
      }
      return write(name, value);
    },
  };
}

test("an unknown pass is distinguishable from an existing blank record and reading never creates a blob", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const missing = await progress.read(key);
  assert.deepEqual(missing, {
    found: false,
    ids: [],
    browsingData: { ids: [], periodImageIds: [], periodArticleIds: [] },
    readingTime: {},
  });
  assert.equal(store.records.size, 0);
  assert.deepEqual(await progress.save(key, { ids: [] }), missing);
  assert.equal(store.records.size, 0);
  await progress.save(key, { ensurePass: true });
  assert.deepEqual(await progress.read(key), { ...missing, found: true });
  const etag = store.records.get(path).etag;
  await progress.save(key, { ensurePass: true });
  assert.equal(store.records.get(path).etag, etag);
});

test("replayed and older progress do not write, but a later opening does", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const payload = { ids: ["first", "second"], readingTime: { first: opened(first) } };
  await progress.save(key, payload);
  const etag = store.records.get(path).etag;
  await progress.save(key, payload);
  await progress.save(key, { ids: ["second"] });
  await progress.save(key, { ensurePass: true });
  assert.equal(store.records.get(path).etag, etag);
  const result = await progress.save(key, { readingTime: { first: opened(last) } });
  assert.notEqual(store.records.get(path).etag, etag);
  assert.equal(result.readingTime.first.lastOpenedAt, last);
});

test("a scratch reset alone never creates a pass, and invalid reset times are ignored on input", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const missing = await progress.read(key);
  assert.deepEqual(await progress.save(key, { browsingData: { scratchResetAt: first } }), missing);
  assert.equal(store.records.size, 0);
  for (const scratchResetAt of ["bad", 42, new Date(Date.now() + 3600000).toISOString()]) {
    const result = await progress.save(key, { browsingData: { ids: ["film-film-one"], scratchResetAt } });
    assert.equal(Object.hasOwn(result.browsingData, "scratchResetAt"), false);
  }
});

test("the most recent scratch reset survives concurrent saves, replays and legacy clients", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  await progress.save(key, { ids: ["film-film-one"], readingTime: { "film-film-one": opened(first) } });
  await Promise.all([
    progress.save(key, { browsingData: { scratchResetAt: last } }),
    progress.save(key, { browsingData: { ids: ["trace-1"], scratchResetAt: first } }),
  ]);
  assert.equal(store.conflicts, 1);
  const etag = store.records.get(path).etag;
  await progress.save(key, { browsingData: { scratchResetAt: first } });
  await progress.save(key, { browsingData: { scratchResetAt: last } });
  assert.equal(store.records.get(path).etag, etag);
  await progress.save(key, { ids: ["film-film-two"], readingTime: { "film-film-two": opened(last) } });
  const result = await progress.read(key);
  assert.equal(result.browsingData.scratchResetAt, last);
  assert.deepEqual(result.ids, ["film-film-one", "trace-1", "film-film-two"]);
  assert.deepEqual(result.readingTime, { "film-film-one": opened(first), "film-film-two": opened(last) });
});

test("a contribution-only pass is restorable even after retrying a partial first write", async () => {
  const store = memoryStore();
  let failRegistration = true;
  Object.assign(contributionStore, store, {
    async create(name, value) {
      if (name === path && failRegistration) throw Error("temporarily unavailable");
      return store.create(name, value);
    },
  });
  const submit = async () => {
    const req = {
      method: "POST",
      headers: { "x-archive-submission-id": "11111111-1111-4111-8111-111111111111" },
      body: { participantKey: key, date: "2026-03-21", url: "https://example.com/verified" },
    };
    const res = {
      setHeader() { return this; },
      status(code) { this.code = code; return this; },
      send(body) { this.data = JSON.parse(body); },
    };
    await contributionHandler(req, res);
    return res;
  };
  assert.equal((await submit()).code, 503);
  assert.equal(store.records.size, 1);
  failRegistration = false;
  const receipt = await submit();
  assert.equal(receipt.code, 200);
  assert.equal(receipt.data.duplicate, true);
  assert.equal(receipt.data.accepted, true);
  assert.equal(JSON.stringify(receipt.data).includes(key), false);
  const restored = await createProgressService(store).read(key);
  assert.equal(restored.found, true);
  assert.deepEqual(restored.ids, []);
  assert.equal(store.records.size, 3);
  const receiptIndexes = [...store.records.keys()].filter(name => name.startsWith("contributions/v1/receipts/"));
  assert.equal(receiptIndexes.length, 1);
  assert.deepEqual(store.records.get(receiptIndexes[0]).value.map(item => item.id), [receipt.data.id]);
});

test("two first saves racing to create the same pass preserve both devices' footprints and dates", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  await Promise.all([
    progress.save(key, {
      browsingData: { ids: ["one"], periodImageIds: ["photo"] },
      readingTime: { shared: opened(last) },
    }),
    progress.save(key, {
      browsingData: { ids: ["two"], periodArticleIds: ["article"] },
      readingTime: { shared: opened(first) },
    }),
  ]);
  assert.equal(store.conflicts, 1);
  const saved = await progress.read(key);
  assert.deepEqual(new Set(saved.ids), new Set(["one", "two"]));
  assert.deepEqual(saved.browsingData.periodImageIds, ["photo"]);
  assert.deepEqual(saved.browsingData.periodArticleIds, ["article"]);
  assert.deepEqual(saved.readingTime.shared, { firstOpenedAt: first, lastOpenedAt: last });
  assert.equal(saved.found, true);
  assert.equal(store.records.size, 1);
});

test("an ETag conflict rereads the winner and merges with legacy ids, even when a device retries", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  await store.create(path, { ids: ["legacy"] });
  assert.deepEqual((await progress.read(key)).ids, ["legacy"]);
  await Promise.all([
    progress.save(key, { ids: ["a", "legacy"] }),
    progress.save(key, { ids: ["b", "legacy"] }),
  ]);
  assert.equal(store.conflicts, 1);
  const result = await progress.save(key, { ids: ["a"] });
  assert.deepEqual(result.ids.sort(), ["a", "b", "legacy"]);
  assert.deepEqual(result.readingTime, {});
  assert.equal(store.records.get(path).value.userCode, key);
  assert.deepEqual(Object.keys(result).sort(), ["browsingData", "found", "ids", "readingTime"]);
});

test("continuous contention fails after a bounded number of retries without overwriting the other device", async () => {
  const store = memoryStore();
  await store.create(path, { ids: ["original"] });
  store.replace = async () => false;
  const progress = createProgressService(store);
  await assert.rejects(progress.save(key, { ids: ["new"] }), /progress_conflict/);
  assert.equal(store.reads, 8);
  assert.deepEqual(store.records.get(path).value, { ids: ["original"] });
});

test("network and JSON decoding errors propagate, preserving the last good version", async () => {
  for (const error of [new Error("offline"), new SyntaxError("bad JSON")]) {
    const store = memoryStore();
    await store.create(path, { ids: ["original"] });
    store.read = async () => {
      throw error;
    };
    const progress = createProgressService(store);
    await assert.rejects(progress.read(key), error);
    await assert.rejects(progress.save(key, { ids: ["new"] }), error);
    assert.deepEqual(store.records.get(path).value, { ids: ["original"] });
  }
});

test("invalid stored shapes, mismatched passes and absent ETags cannot be overwritten", async () => {
  for (const value of [
    null,
    [],
    {},
    { ids: "not an array" },
    { ids: ["original"], readingTime: { one: {} } },
    { userCode: "different-reading-pass", ids: ["original"] },
    { browsingData: { ids: ["original"], periodImageIds: "malformed" } },
    { browsingData: { ids: ["original"], scratchResetAt: "invalid" } },
  ]) {
    const store = memoryStore();
    await store.create(path, value);
    const progress = createProgressService(store);
    await assert.rejects(progress.save(key, { ids: ["new"] }), /invalid_progress/);
    assert.deepEqual(store.records.get(path).value, value);
  }
  const store = memoryStore();
  store.records.set(path, { value: { ids: ["original"] } });
  await assert.rejects(
    createProgressService(store).save(key, { ids: ["new"] }),
    /missing_progress_version/,
  );
  assert.deepEqual(store.records.get(path).value.ids, ["original"]);
});

test("a failed write never reports a successful sync", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  store.create = async () => {
    throw new Error("storage offline");
  };
  await assert.rejects(progress.save(key, { ids: ["unsaved"] }), /storage offline/);
  assert.equal(store.records.size, 0);
});

test("concurrent progress, letters and pass registration merge without permitting client edits to the private list", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const a = { id: "a".repeat(32), createdAt: first };
  const b = { id: "b".repeat(32), createdAt: last };
  await Promise.all([
    progress.rememberLetter(key, { ...a, message: "private" }),
    progress.save(key, { ids: ["one"], letters: [{ id: "d".repeat(32), createdAt: last }] }),
    progress.rememberLetter(key, b),
    progress.save(key, { ensurePass: true }),
  ]);
  assert.ok(store.conflicts);
  assert.deepEqual((await progress.read(key)).ids, ["one"]);
  assert.deepEqual(await progress.letters(key), [b, a]);
  assert.deepEqual(store.records.get(path).value.letters, [b, a]);
  assert.equal((await progress.save(key, { ids: ["two"], letters: [] })).letters, undefined);
  assert.deepEqual((await progress.read(key)).ids, ["one", "two"]);
  assert.deepEqual(await progress.letters(key), [b, a]);
});

test("the newest twenty server pointers survive old retries and never appear in sync replies", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const items = Array.from({ length: 21 }, (_, i) => ({
    id: String(i).padStart(32, "0"),
    createdAt: new Date(Date.parse(first) + i * 1000).toISOString(),
  }));
  for (const item of items) await progress.rememberLetter(key, item);
  const etag = store.records.get(path).etag;
  await progress.rememberLetter(key, items[0]);
  await progress.rememberLetter(key, items[10]);
  assert.equal(store.records.get(path).etag, etag);
  assert.deepEqual(await progress.letters(key), items.slice(1).reverse());
  const snapshot = await progress.read(key);
  assert.equal(snapshot.found, true);
  assert.deepEqual(snapshot.ids, []);
  assert.equal(snapshot.letters, undefined);
});

test("a damaged letter list does not hide readable history or allow overwriting the original", async () => {
  const store = memoryStore();
  const progress = createProgressService(store);
  const old = { ids: ["kept"], letters: [{ id: "bad" }] };
  await store.create(path, old);
  assert.deepEqual((await progress.read(key)).ids, ["kept"]);
  await assert.rejects(progress.letters(key), /invalid_progress_letter/);
  await assert.rejects(progress.save(key, { ids: ["new"] }), /invalid_progress_letter/);
  assert.deepEqual(store.records.get(path).value, old);
});
