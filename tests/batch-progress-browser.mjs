// node tests/batch-progress-browser.mjs dist
// No server, saved credentials or real API. Serve the built reader through
// Playwright's request interception, with one fresh storage context per case.
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const dist = await realpath(process.argv[2] || "dist");
const origin = "http://127.0.0.1:38164";
const A = "batch-reader-fiction-A";
const B = "batch-reader-fiction-B";
const remote = "event-from-other-reader";
const synced = "足迹已同步";
const writeButton = ".progress-section button.sync-now";
const pending = /本机|本地|暂存|尚未同步|待同步|离线|等待同步|稍后重试/;
const list = (body) => body.browsingData?.ids ?? body.ids ?? [];
const snapshot = (key, ids, readingTime = {}, found = true) => ({
  found, userCode: key, ids, browsingData: { ids, periodImageIds: [], periodArticleIds: [] }, readingTime,
});
const browser = await chromium.launch({ channel: "chrome", headless: true });
const failures = [];

async function until(predicate, reason) {
  const deadline = Date.now() + 6000;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw Error(reason);
    await delay(40);
  }
}

async function scenario(name, run) {
  const context = await browser.newContext({
    locale: "zh-CN", reducedMotion: "reduce", serviceWorkers: "block",
    viewport: { width: 1280, height: 840 },
  });
  const state = {
    offline: false, mode: "save", writes: [], errors: [], reads: [],
    cloud: new Map([[B, snapshot(B, [remote])]]),
  };
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => state.errors.push(error.message));
  const summary = page.locator(".progress-section");
  const status = () => summary.locator(".progress-sync [role=status]").innerText();
  const local = (key = A) => page.evaluate((key) =>
    JSON.parse(localStorage.getItem("trace-archive-personal-v3:" + key)), key);
  const calls = () => page.evaluate(() => JSON.parse(sessionStorage.testCalls || "[]"));
  const waitSynced = () => until(async () => (await status()).includes(synced), "sync not acknowledged");
  const waitPending = () => until(async () => {
    const text = await status();
    return !text.includes(synced) && !text.includes("正在同步足迹") && pending.test(text);
  }, "no local pending state");
  const ready = async () => {
    await page.locator(".archive-shell.is-ready").waitFor();
    await summary.waitFor();
    await until(async () => !/正在读取足迹/.test(await status()), "initial progress read stalled");
  };
  const tick = async (milliseconds) => {
    await page.clock.fastForward(milliseconds);
    await delay(120);
  };
  const changeNetwork = async (online) => {
    state.offline = !online;
    await page.evaluate((connected) => {
      sessionStorage.testOffline = connected ? "0" : "1";
      window.dispatchEvent(new Event(connected ? "online" : "offline"));
    }, online);
  };
  const open = async (index, key = A) => {
    const before = list(await local(key));
    await page.locator(".period-event-main").nth(index).click();
    await until(async () => list(await local(key)).length === before.length + 1, "new opening not persisted locally");
    const result = await local(key);
    const id = list(result).find((value) => !before.includes(value));
    assert.ok(id?.startsWith("event-"));
    assert.ok(result.readingTime[id]?.firstOpenedAt && result.readingTime[id]?.lastOpenedAt);
    return id;
  };
  try {
    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/progress" && request.method() === "POST") {
        const body = request.postDataJSON();
        const { key } = body;
        if (key !== A && key !== B) {
          state.errors.push("Unexpected pass");
          return route.abort();
        }
        const previous = state.cloud.get(key) || snapshot(key, [], {}, false);
        (body.action === "read" ? state.reads : state.writes).push(body);
        if (state.offline) return route.abort("internetdisconnected");
        if (body.action === "read") return route.fulfill({ json: previous });
        if (state.mode === "fail") return route.fulfill({ status: 503, json: { error: "temporary" } });
        if (state.mode === "partial") return route.fulfill({ json: snapshot(key, []) });
        if (state.gate) await state.gate;
        const saved = snapshot(key, [...new Set([...list(previous), ...list(body)])],
          { ...previous.readingTime, ...body.readingTime });
        state.cloud.set(key, saved);
        return route.fulfill({ json: saved }).catch(() => {});
      }
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({ json: { items: [], traces: [], events: [], records: [], guestbook: [] } });
      if (url.pathname === "/left") return route.fulfill({ contentType: "text/html", body: "<title>Left</title>" });
      const file = resolve(dist, url.pathname === "/" ? "index.html" : "." + decodeURIComponent(url.pathname));
      if (!file.startsWith(dist + sep) || !["GET", "HEAD"].includes(request.method())) return route.abort();
      return route.fulfill({ path: file }).catch(() => route.abort().catch(() => {}));
    });
    await context.addInitScript(({ origin, pass }) => {
      if (location.origin !== origin) return;
      const key = "trace-archive-passport-v1";
      if (!localStorage.getItem(key)) localStorage.setItem(key, pass);
      localStorage.setItem("trace-archive-passport-seen-v1", "yes");
      localStorage.setItem("trace-archive-locale-v1", "zh");
      Object.defineProperty(navigator, "onLine", { get: () => sessionStorage.testOffline !== "1" });
      // Let React process the click but never navigate to the real source.
      document.addEventListener("click", (event) => {
        if (event.target.closest("a[target=_blank]")) event.preventDefault();
      });
      const send = window.fetch.bind(window);
      window.fetch = (url, init) => {
        if (new URL(url, location.href).pathname === "/api/progress" && typeof init?.body === "string") {
          const body = JSON.parse(init.body);
          if (body.action !== "read") {
            const calls = JSON.parse(sessionStorage.testCalls || "[]");
            calls.push({ key: body.key, keepalive: !!init.keepalive, ids: body.browsingData?.ids ?? body.ids ?? [],
              bytes: new TextEncoder().encode(init.body).byteLength });
            sessionStorage.testCalls = JSON.stringify(calls);
          }
        }
        return send(url, init);
      };
    }, { origin, pass: A });
    await page.clock.install();
    await page.goto(origin);
    await ready();
    await until(() => state.reads.length > 0, "no initial progress request");
    await run({ state, page, local, status, waitSynced, waitPending, open, tick, changeNetwork, ready, calls });
    assert.deepEqual(state.errors, []);
    console.log("PASS", name);
  } catch (error) {
    const details = await summary.locator(".progress-meta").textContent({ timeout: 300 }).catch(() => "");
    failures.push({ name, message: error.message, details, reads: state.reads.length, writes: state.writes.length, errors: state.errors });
    console.error("FAIL", name, error.message, details);
  } finally {
    state.release?.();
    await context.close();
  }
}

async function restore(page, key) {
  const header = page.locator(".header-tools");
  if (!(await header.locator(".reader-tools-panel").isVisible())) await header.locator("summary").click();
  await header.locator(".reader-tools-panel .quiet-link").first().click();
  const dialog = page.locator(".passport-dialog:has(#passport-title)");
  await dialog.locator(".passport-recovery summary").click();
  await dialog.locator('input:not([type="file"]):visible').fill(key);
  await dialog.locator("button.open-button").first().click();
  await dialog.waitFor({ state: "detached" });
}

try {
  await scenario("five minutes from first addition, no write on tab switch, repeated opening syncs the latest timestamp",
    async ({ page, state, local, open, tick, waitPending, waitSynced, ready }) => {
      const one = await open(0);
      await waitPending();
      await tick(120_000);
      const two = await open(1);
      await page.evaluate(() => {
        for (const hidden of [true, false]) {
          Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
          Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
          document.dispatchEvent(new Event("visibilitychange"));
        }
        delete document.hidden;
        delete document.visibilityState;
      });
      await tick(170_000);
      assert.equal(state.writes.length, 0, "writing before the initial batch deadline");
      await tick(15_000);
      await waitSynced();
      assert.equal(state.writes.length, 1, "expected one coalesced write");
      assert.deepEqual(list(state.writes[0]).sort(), [one, two].sort());
      const prior = (await local()).readingTime[one];
      await tick(5000);
      await page.locator(".period-event-main").first().click();
      await until(async () => (await local()).readingTime[one].lastOpenedAt > prior.lastOpenedAt,
        "repeat visit did not update local lastOpenedAt");
      const repeat = (await local()).readingTime[one];
      assert.equal(repeat.firstOpenedAt, prior.firstOpenedAt);
      await tick(290_000);
      assert.equal(state.writes.length, 1, "a repeat should not cause an immediate write");
      await tick(15_000);
      await waitSynced();
      assert.equal(state.writes.length, 2, "a repeat should coalesce into the next batch");
      assert.deepEqual(state.cloud.get(A).readingTime[one], repeat, "latest opening time must reach the server");
      await page.reload();
      await ready();
      await tick(12_000);
      assert.equal(state.writes.length, 2, "a restart uploaded an acknowledged repeat");
      assert.deepEqual((await local()).readingTime[one], repeat, "the cloud read rolled back a newer local timestamp");
    });

  await scenario("manual sync rejects a 503 and an incomplete 200, retry includes all pending data",
    async ({ page, state, open, local, waitPending, waitSynced, status }) => {
      const one = await open(0);
      const button = page.locator(writeButton);
      await waitPending();
      await page.evaluate(() => {
        window.falseSuccess = false;
        const target = document.querySelector(".progress-section");
        window.syncObserver = new MutationObserver(() => {
          if (target.textContent.includes("足迹已同步")) window.falseSuccess = true;
        });
        syncObserver.observe(target, { subtree: true, childList: true, characterData: true });
      });
      for (const mode of ["fail", "partial"]) {
        state.mode = mode;
        const before = state.writes.length;
        await button.click();
        await until(() => state.writes.length > before, "manual sync did not write immediately");
        await delay(100);
        await waitPending();
        assert.equal((await status()).includes(synced), false);
        assert.ok(list(await local()).includes(one));
      }
      assert.equal(await page.evaluate(() => {
        syncObserver.disconnect();
        return falseSuccess;
      }), false, "success flashed before a complete receipt");
      const two = await open(1);
      state.mode = "save";
      await button.click();
      await waitSynced();
      assert.deepEqual(list(state.writes.at(-1)).sort(), [one, two].sort());
      assert.deepEqual(list(state.cloud.get(A)).sort(), [one, two].sort());
      for (const id of [one, two]) assert.ok(state.cloud.get(A).readingTime[id]?.firstOpenedAt);
    });

  await scenario("an in-flight save cannot acknowledge a later opening",
    async ({ page, state, open, local, waitSynced, waitPending }) => {
      const first = await open(0);
      await waitPending();
      state.gate = new Promise((resolve) => { state.release = resolve; });
      await page.locator(writeButton).click();
      await until(() => state.writes.length === 1, "no held save");
      const later = await open(1);
      state.release();
      await until(() => state.cloud.has(A), "held save never completed");
      await delay(150);
      assert.deepEqual(list(await local()).sort(), [first, later].sort());
      if (!list(state.cloud.get(A)).includes(later)) {
        await waitPending();
        await page.locator(writeButton).click();
      }
      await waitSynced();
      assert.deepEqual(list(state.cloud.get(A)).sort(), [first, later].sort());
    });

  await scenario("offline opening survives refresh and reconnects without waiting five minutes",
    async ({ page, state, changeNetwork, ready, open, local, tick, waitSynced, waitPending }) => {
      await changeNetwork(false);
      const one = await open(0);
      const time = (await local()).readingTime[one];
      await page.reload();
      await ready();
      await waitPending();
      assert.equal(await page.locator(".progress-total strong").innerText(), "1");
      assert.deepEqual((await local()).readingTime[one], time);
      assert.equal(state.cloud.has(A), false);
      await changeNetwork(true);
      await tick(8000);
      await waitSynced();
      assert.deepEqual(list(state.cloud.get(A)), [one]);
      assert.deepEqual(state.cloud.get(A).readingTime[one], time);
    });

  await scenario("real pagehide sends keepalive and the next visit recovers an unacknowledged write",
    async ({ page, state, open, calls, tick, local, ready, waitPending, waitSynced }) => {
      const id = await open(0);
      await waitPending();
      state.mode = "fail";
      await page.goto(origin + "/left");
      const attempts = await calls();
      assert.ok(attempts.some((call) => call.keepalive && call.key === A && call.ids.includes(id)),
        "pagehide did not issue a keepalive for the pending opening");
      assert.ok(list(await local()).includes(id));
      assert.ok(!state.cloud.has(A));
      state.mode = "save";
      await page.goto(origin);
      await ready();
      await tick(8000);
      await waitSynced();
      assert.deepEqual(list(state.cloud.get(A)), [id]);
    });

  await scenario("late receipt after pass switch cannot merge readers or erase pending data",
    async ({ page, state, local, open, tick, waitPending, waitSynced }) => {
      const one = await open(0);
      await waitPending();
      state.gate = new Promise((resolve) => { state.release = resolve; });
      await page.locator(writeButton).click();
      await until(() => state.writes.length > 0, "no in-flight A write");
      await restore(page, B);
      await until(async () => (await local(B))?.browsingData.ids.includes(remote), "B snapshot not restored");
      state.release();
      await delay(150);
      assert.deepEqual(list(await local(B)), [remote]);
      const two = await open(1, B);
      await waitPending();
      await page.locator(writeButton).click();
      await waitSynced();
      await tick(310_000);
      assert.deepEqual(list(await local(A)), [one]);
      assert.deepEqual(list(await local(B)).sort(), [remote, two].sort());
      assert.ok(state.writes.every((body) => body.key === A
        ? !list(body).some((id) => id === remote || id === two)
        : !list(body).includes(one)));
      assert.deepEqual(list(state.cloud.get(B)).sort(), [remote, two].sort());
    });

  await scenario("leaving immediately after Sync now keeps the pending request alive",
    async ({ page, state, open, calls, local, ready, tick, waitPending, waitSynced }) => {
      const id = await open(0);
      await waitPending();
      state.gate = new Promise((resolve) => { state.release = resolve; });
      await page.locator(writeButton).click();
      await until(() => state.writes.length === 1, "manual save did not start");
      await page.goto(origin + "/left");
      const requests = await calls();
      assert.ok(requests.some((request) => request.key === A && request.keepalive && request.ids.includes(id)),
        "an ordinary in-flight POST could be lost on pagehide");
      assert.equal(requests.filter((request) => request.keepalive).length, 1,
        "avoid issuing a second keepalive when the first one is still active");
      assert.ok(list(await local()).includes(id));
      state.release();
      await page.goto(origin);
      await ready();
      await tick(8000);
      await waitSynced();
      assert.deepEqual(list(state.cloud.get(A)), [id]);
    });

  await scenario("automatic retry recovers a 503 then an incomplete receipt without further clicks",
    async ({ page, state, tick, open, waitPending, waitSynced }) => {
      const id = await open(0);
      await waitPending();
      state.mode = "fail";
      await page.locator(writeButton).click();
      await until(() => state.writes.length === 1, "missing initial write");
      await waitPending();
      state.mode = "partial";
      await tick(3200);
      await until(() => state.writes.length === 2, "no first automatic retry");
      await waitPending();
      assert.equal(state.cloud.has(A), false);
      state.mode = "save";
      await tick(6200);
      await waitSynced();
      assert.equal(state.writes.length, 3);
      assert.deepEqual(list(state.cloud.get(A)), [id]);
    });

  await scenario("blocked browser storage warns the reader and manual sync preserves the opening",
    async ({ page, state, local, ready, status, waitSynced }) => {
      // The reader already has a known pass. Simulate a blocked write mid-visit,
      // leaving the existing copy readable but unusable as an acknowledgement.
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === localStorage) throw new DOMException("Storage blocked", "SecurityError");
          return set.call(this, key, value);
        };
      });
      await page.locator(".period-event-main").first().click();
      await until(async () => (await status()).includes("本机保存失败"), "no warning after blocked storage");
      assert.equal(await page.locator(".progress-total strong").innerText(), "1");
      assert.deepEqual(list(await local()), [], "blocked write unexpectedly persisted");
      assert.equal(await page.locator(writeButton).isEnabled(), true);
      await page.locator(writeButton).click();
      await waitSynced();
      const sent = state.cloud.get(A);
      assert.equal(list(sent).length, 1);
      const [id] = list(sent);
      assert.ok(sent.readingTime[id]?.firstOpenedAt);
      assert.deepEqual(list(await local()), [], "storage unexpectedly recovered before navigation");
      await page.reload();
      await ready();
      await waitSynced();
      assert.deepEqual(list(await local()), [id]);
      assert.deepEqual((await local()).readingTime[id], sent.readingTime[id]);
      assert.equal(state.writes.length, 1);
    });

  for (const saving of [false, true]) {
    await scenario(saving
      ? "leaving during a large manual save sends a compact keepalive delta"
      : "large local history sends a small keepalive delta without dropping earlier entries",
    async ({ page, state, tick, open, calls, local, ready, waitPending, waitSynced }) => {
      const ids = Array.from({ length: 720 }, (_, index) => "event-fixture-history-" + index);
      const at = "2026-03-16T00:01:00.000Z";
      const times = Object.fromEntries(ids.map((id) => [id, { firstOpenedAt: at, lastOpenedAt: at }]));
      state.cloud.set(A, snapshot(A, ids, times));
      await page.reload();
      await ready();
      await waitSynced();
      await until(async () => list(await local()).length === ids.length, "large cloud snapshot not restored");
      assert.ok(Buffer.byteLength(JSON.stringify(await local())) > 64 * 1024);
      const added = await open(0);
      await waitPending();
      if (saving) {
        state.gate = new Promise((resolve) => { state.release = resolve; });
        await page.locator(writeButton).click();
        await until(() => state.writes.length === 1, "expected a large manual save");
      }
      await page.goto(origin + "/left");
      const exit = (await calls()).filter((request) => request.keepalive && request.key === A);
      assert.ok(exit.some((request) => request.ids.includes(added)), "new ID missing from keepalive");
      assert.ok(exit.reduce((sum, request) => sum + request.bytes, 0) <= 64 * 1024, "keepalive exceeds budget");
      const history = await local();
      assert.deepEqual(list(history).sort(), [...ids, added].sort());
      state.release?.();
      await page.goto(origin);
      await ready();
      await tick(8000);
      await waitSynced();
      assert.deepEqual(list(state.cloud.get(A)).sort(), [...ids, added].sort());
      assert.equal((await local()).readingTime[ids[0]].firstOpenedAt, at);
    });
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, []);
