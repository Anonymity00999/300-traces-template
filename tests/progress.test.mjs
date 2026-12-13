import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Production imports compiled .js files. Run the same module directly from TypeScript in Node.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier === "../app/participant-data.js" ? "../app/participant-data.ts" : specifier,
      context,
    );
  },
});
const { createProgressService } = await import("../server/progress-service.ts");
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
  await progress.save(key, { ids: [] });
  assert.deepEqual(await progress.read(key), { ...missing, found: true });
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
