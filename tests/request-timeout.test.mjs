import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

// Run the real browser API module under Node, with Vite's default environment.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "./api-base" ? "./api-base.ts" : specifier, context);
  },
  load(url, context, next) {
    const module = next(url, context);
    if (!/\/app\/(archive-service|api-base)\.ts$/.test(url)) return module;
    return { ...module, source: module.source.toString().replaceAll("import.meta.env", "({})") };
  },
});
const { archiveRequest, archiveRequestWithEndpoint, readCommunity } = await import("../app/archive-service.ts");
hooks.deregister();

// No real requests, wall-clock waits or changes to Node's own stream timers.
function fixture(t, respond) {
  const timers = new Map();
  globalThis.window = {
    location: { hostname: "reader.test" },
    setTimeout(callback, ms) {
      timers.set(callback, ms);
      return callback;
    },
    clearTimeout(callback) { timers.delete(callback); },
  };
  const fetch = t.mock.method(globalThis, "fetch", respond);
  t.after(() => {
    delete globalThis.window;
    assert.equal(timers.size, 0, "all request deadlines cleared");
  });
  return {
    fetch,
    expire() {
      assert.deepEqual([...timers.values()], [15_000]);
      [...timers.keys()][0]();
    },
  };
}

function partialResponse(contentType = "application/json") {
  const cancel = [];
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"ok":true,')); },
    cancel(reason) { cancel.push(reason); },
  }), { status: 201, headers: { "content-type": contentType } });
  return { response, cancel };
}

test("one deadline covers a request stalled before the headers", async (t) => {
  const { expire, fetch } = fixture(t, () => new Promise(() => {}));
  const pending = archiveRequest("/api/progress");
  expire();
  await assert.rejects(pending, { name: "TimeoutError" });
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
});

test("a partial 201 feedback receipt times out without reporting success or duplicating the POST", async (t) => {
  const { response, cancel } = partialResponse();
  const { expire, fetch } = fixture(t, async () => response);
  const pending = archiveRequest("/api/guestbook", {
    method: "POST", body: "{}", headers: { "x-archive-submission-id": "fixture" },
  });
  await setImmediate();
  expire();
  await assert.rejects(pending, { name: "TimeoutError" });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1].headers["x-archive-submission-id"], "fixture");
  assert.equal(cancel.length, 1, "the incomplete stream was cancelled");
});

test("caller cancellation still reaches a stalled body and releases the listener", async (t) => {
  const { response, cancel } = partialResponse();
  fixture(t, async () => response);
  const caller = new AbortController();
  const reason = new Error("reader left");
  const pending = archiveRequest("/api/admin", { signal: caller.signal });
  await setImmediate();
  caller.abort(reason);
  await assert.rejects(pending, (error) => error === reason);
  assert.equal(cancel.length, 1);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
});

test("an already cancelled request never starts", async (t) => {
  const { fetch } = fixture(t, () => assert.fail("unexpected fetch"));
  await assert.rejects(archiveRequest("/api/admin", { signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("a complete 201 receipt reaches the existing feedback validator unchanged", async (t) => {
  const receipt = { id: "fixture", ok: true, createdAt: "2026-03-21T01:00:00.000Z" };
  fixture(t, async () => Response.json(receipt, { status: 201 }));
  const response = await archiveRequest("/api/guestbook", { method: "POST", body: "{}" });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), receipt);
});

test("a broken body propagates the transfer error and clears the deadline", async (t) => {
  const broken = new Error("connection closed");
  fixture(t, async () => new Response(new ReadableStream({
    pull(controller) { controller.error(broken); },
  })));
  await assert.rejects(archiveRequest("/api/progress"), (error) => error === broken);
});

test("completed responses keep identity, headers, status and a readable, cloneable body", async (t) => {
  const source = Response.json({ id: "fixture" }, { status: 409, headers: { etag: '"v1"' } });
  fixture(t, async () => source);
  const caller = new AbortController();
  const { response, endpoint } = await archiveRequestWithEndpoint("/api/review", { signal: caller.signal });
  assert.equal(endpoint, "/api/review");
  assert.equal(response, source);
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("etag"), '"v1"');
  assert.equal(response.bodyUsed, false);
  assert.equal(getEventListeners(caller.signal, "abort").length, 0);
  caller.abort();
  assert.deepEqual(await response.clone().json(), { id: "fixture" });
  assert.equal(await response.text(), '{"id":"fixture"}');
});

test("community cache revalidation accepts 304 responses with no body", async (t) => {
  fixture(t, async () => new Response(null, { status: 304 }));
  assert.deepEqual(await readCommunity('"v1"'), { etag: '"v1"', endpoint: "/api/community", notModified: true });
});

for (const type of ["audio/mpeg", "video/mp4"]) {
  test(`${type} remains streamable without waiting for the end of playback`, async (t) => {
    const { response, cancel } = partialResponse(type);
    fixture(t, async () => response);
    const media = await archiveRequest("/api/media-submission?kind=" + type.split("/")[0]);
    assert.equal(media.bodyUsed, false);
    assert.equal(cancel.length, 0);
    await media.body.cancel();
  });
}
