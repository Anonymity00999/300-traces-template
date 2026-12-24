// Controller + real progress merge, never a remote store.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(s, c, next) {
    if (/^\.{1,2}\//.test(s) && !s.endsWith(".ts"))
      s = s.replace(/\.js$/, "") + ".ts";
    return next(s, c);
  },
});
const { createProgressSync, importFlag } = await import(
  "../app/progress-sync.ts"
);
const { createProgressService } = await import("../server/progress-service.ts");
hooks.deregister();

const key = "batch-recovery-test-one";
const first = "2026-03-16T10:10:00.000Z";
const empty = {
  ids: [],
  periodArticleIds: [],
  periodImageIds: [],
  readingTime: {},
};
const read = {
  ...empty,
  ids: ["trace-1"],
  readingTime: { "trace-1": { firstOpenedAt: first, lastOpenedAt: first } },
};
function fixture(t, initial = empty) {
  const local = new Map();
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    hidden: false,
  });
  Object.assign(globalThis, { window, document });
  Object.assign(window, {
    localStorage: {
      getItem: (key) => local.get(key) ?? null,
      setItem: (key, value) => local.set(key, value),
    },
  });
  Object.defineProperty(navigator, "onLine", {
    value: true,
    configurable: true,
  });
  let stored = null;
  const writes = [];
  const store = {
    async read() {
      return stored;
    },
    async create(path, value) {
      stored = { etag: "1", value };
      writes.push(value);
      return true;
    },
    async replace(path, value) {
      stored = { etag: "2", value };
      writes.push(value);
      return true;
    },
  };
  const service = createProgressService(store);
  const requests = [];
  const flags = importFlag(key);
  const config = { hold: null };
  const request = async (code, payload) => {
    requests.push(payload);
    const result =
      payload.action === "read"
        ? await service.read(code)
        : await service.save(code, payload);
    if (config.hold) await config.hold;
    return {
      found: result.found,
      progress: { ...result.browsingData, readingTime: result.readingTime },
    };
  };
  const states = [];
  const sync = createProgressSync(
    key,
    initial,
    request,
    () => {},
    (s) => states.push(s),
  );
  t.after(() => sync.dispose());
  return { local, writes, requests, sync, states, config, flags };
}

test("leaving before the first response cannot turn passive views into saves", async (t) => {
  const { sync, requests } = fixture(t, read);
  sync.observe({ ...read, periodImageIds: ["later"] }, true);
  sync.leave();
  sync.initialize(null);
  sync.leave();
  assert.equal(requests.length, 0);
});

test("registration during a read-only retry still registers the pass exactly once", async (t) => {
  const { sync, writes, config, requests } = fixture(t);
  sync.initialize(null);
  const hold = Promise.withResolvers();
  config.hold = hold.promise;
  const retry = sync.save(),
    register = sync.register();
  hold.resolve();
  await retry;
  assert.equal(await register, true);
  assert.equal(requests.length, 2);
  assert.equal(writes.length, 1);
  assert.equal(requests[1].ensurePass, true);
});

test("only a deliberate import may initialise a reset without openings", async (t) => {
  const { sync, writes, flags, local, states } = fixture(t);
  sync.initialize({ found: false, progress: empty });
  local.set(flags, "import-one");
  sync.observe({ ...empty, scratchResetAt: first }, true);
  assert.ok(await sync.save());
  assert.equal(writes.length, 1);
  assert.equal(writes[0].browsingData.scratchResetAt, first);
  assert.equal(states.at(-1), "synced");
});

test("rotations during import are local, while later import tokens stay pending", async (t) => {
  const { sync, writes, config, local, flags } = fixture(t);
  sync.initialize({ found: false, progress: empty });
  const hold = Promise.withResolvers();
  config.hold = hold.promise;
  local.set(flags, "import-one");
  sync.observe({ ...empty, periodImageIds: ["a"] }, true);
  const first = sync.save();
  sync.observe({ ...empty, periodImageIds: ["a", "b"] }, true);
  hold.resolve();
  assert.ok(await first);
  assert.ok(!local.get(flags));
  sync.leave();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].browsingData.periodImageIds, ["a"]);
  local.set(flags, "import-two");
  sync.observe({ ...empty, periodImageIds: ["a", "b", "c"] }, true);
  const second = sync.save();
  local.set(flags, "import-three");
  sync.observe({ ...empty, periodImageIds: ["a", "b", "c", "d"] }, true);
  await second;
  assert.equal(local.get(flags), "import-three");
  assert.ok(await sync.save());
  assert.deepEqual(writes.at(-1).browsingData.periodImageIds, [
    "a",
    "b",
    "c",
    "d",
  ]);
});
