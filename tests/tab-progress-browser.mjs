// node tests/tab-progress-browser.mjs — an in-memory build with a fresh browser
// profile. Neither the hook's fetch nor page navigation reaches a real server.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");
const entry = resolve(root, "tests/tab-progress-fixture.js");
const passA = "tab-progress-example-A";
const passB = "tab-progress-example-B";
const url = "http://127.0.0.1/fixture";
const harness = `
  import { createElement } from "react";
  import { createRoot } from "react-dom/client";
  import { useReadingProgress } from "../app/use-reading-progress.ts";
  function Reader() {
    window.reader = useReadingProgress(() => {});
    return null;
  }
  createRoot(document.getElementById("test")).render(createElement(Reader));
`;
const result = await build({
  root, configFile: false, envDir: false, publicDir: false, logLevel: "error",
  plugins: [{
    name: "tab-progress-fixture",
    resolveId(id) { if (id === entry) return entry; },
    load(id) { if (id === entry) return harness; },
  }],
  build: { write: false, rollupOptions: { input: entry } },
});
const source = result.output.find((chunk) => chunk.isEntry).code;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  await context.route("**/*", (route) => {
    if (route.request().url() === url) return route.fulfill({
      contentType: "text/html", body: '<div id="test"></div><script type="module" src="/test.js"></script>',
    });
    if (route.request().url() === new URL("/test.js", url).href)
      return route.fulfill({ contentType: "text/javascript", body: source });
    return route.abort();
  });
  await context.addInitScript(({ passA, passB }) => {
    const active = "trace-archive-passport-v1";
    if (!localStorage.getItem(active)) localStorage.setItem(active, passA);
    addEventListener("storage", (event) => {
      if (window.blockStorage) event.stopImmediatePropagation();
    });
    window.snapshot = (key) => JSON.parse(localStorage.getItem("trace-archive-personal-v3:" + key));
    window.writes = 0;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("trace-archive-personal-v3:")) window.writes++;
      return set.call(this, key, value);
    };
    window.saves = [];
    window.fetch = async (endpoint, init) => {
      if (endpoint !== "/api/progress") throw Error("Unexpected endpoint");
      const request = JSON.parse(init.body);
      if (request.action !== "read") window.saves.push(request);
      if (request.key === passB && request.action === "read") {
        return Response.json({ found: true, userCode: passB, ids: ["event-other"], readingTime: {} });
      }
      throw new TypeError("Offline fixture");
    };
  }, { passA, passB });
  const errors = [];
  const open = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page.waitForFunction(() => window.reader?.syncReady);
    return page;
  };
  const a = await open(), b = await open();
  const view = (page) => page.evaluate(() => ({
    ids: reader.readIds, times: reader.readingTime, reset: reader.scratchResetAt,
    writes, saves, active: reader.passport, stored: snapshot(reader.passport),
  }));
  const read = (page, id) => page.evaluate((id) => reader.markContentRead("event", id), id);
  const waitForId = (page, id) => page.waitForFunction((id) => reader.readSet.has(id), "event-" + id);
  await Promise.all([read(a, "one"), read(b, "two")]);
  await Promise.all([waitForId(a, "two"), waitForId(b, "one")]);
  const first = (await view(b)).times["event-one"];
  await read(b, "one");
  await a.waitForFunction((last) => reader.readingTime["event-one"].lastOpenedAt > last, first.lastOpenedAt);
  assert.equal((await view(a)).times["event-one"].firstOpenedAt, first.firstOpenedAt);
  await a.evaluate(() => {
    reader.setPeriodImageReadIds(["fixture-photo"]);
    reader.setPeriodArticleReadIds(["fixture-article"]);
    reader.resetScratch();
  });
  await b.waitForFunction(() => reader.periodImageReadIds.includes("fixture-photo") &&
    reader.periodArticleReadIds.includes("fixture-article") && reader.scratchResetAt);
  const reset = (await view(b)).reset;
  await b.evaluate(() => {
    const key = "trace-archive-personal-v3:" + reader.passport;
    const newValue = JSON.stringify({ userCode: reader.passport, browsingData: { ids: ["stale"] } });
    dispatchEvent(new StorageEvent("storage", { storageArea: localStorage, key, newValue }));
  });
  await b.reload();
  await waitForId(b, "one");
  await b.waitForFunction(() => reader.syncReady);
  const reopened = await view(b);
  assert.deepEqual(reopened.ids.sort(), ["event-one", "event-two"]);
  assert.equal(reopened.reset, reset);
  assert.deepEqual(reopened.saves, [], "Reopening a local snapshot must not upload it before a successful read");
  const before = [(await view(a)).writes, reopened.writes];
  // Normal saves are batched. After a failed initial read, the reopened tab
  // can retry a read without writing. Request registration on each tab so
  // both send the merged snapshot even when the fixture stays unavailable.
  for (const tab of [a, b]) {
    await tab.bringToFront();
    const attempted = (await view(tab)).saves.length;
    assert.equal(await tab.evaluate(() => reader.ensurePass()), false, "Offline registration must not be acknowledged");
    const sent = (await view(tab)).saves.slice(attempted).find(save => save.ensurePass);
    assert.ok(sent, "Each tab must attempt its own registration");
    assert.deepEqual([...sent.browsingData.ids].sort(), ["event-one", "event-two"]);
    assert.deepEqual(sent.browsingData.periodImageIds, ["fixture-photo"]);
    assert.deepEqual(sent.browsingData.periodArticleIds, ["fixture-article"]);
    assert.equal(sent.browsingData.scratchResetAt, reset);
    assert.deepEqual(sent.readingTime, reopened.times);
  }
  await a.waitForTimeout(1400); // detect delayed local write loops, independently of the network schedule
  const steady = await Promise.all([view(a), view(b)]);
  assert.deepEqual(steady.map((tab) => tab.writes), before);
  for (const tab of steady) {
    assert.ok(tab.saves.length > 0);
    assert.ok(tab.saves.every((save) => save.key === passA));
  }
  // A background tab can miss an event. Its next write must merge the latest
  // disk snapshot even if React still holds an older one.
  await b.evaluate(() => { window.blockStorage = true; });
  await read(a, "five");
  await a.waitForFunction(() => snapshot(reader.passport).browsingData.ids.includes("event-five"));
  assert.ok(!(await view(b)).ids.includes("event-five"));
  await read(b, "six");
  await Promise.all([waitForId(b, "five"), waitForId(a, "six")]);
  await b.evaluate(() => { window.blockStorage = false; });
  assert.equal(await b.evaluate((key) => reader.restorePass(key), passB), true);
  await waitForId(b, "other");
  await Promise.all([read(a, "three"), read(b, "four")]);
  await Promise.all([waitForId(a, "three"), waitForId(b, "four")]);
  const [left, right] = await Promise.all([view(a), view(b)]);
  assert.equal(left.active, passA);
  assert.equal(right.active, passB);
  assert.deepEqual(left.stored.browsingData.ids.sort(), ["event-five", "event-one", "event-six", "event-three", "event-two"]);
  assert.deepEqual(right.stored.browsingData.ids.sort(), ["event-four", "event-other"]);
  assert.equal(right.reset, undefined);
  assert.equal(await a.evaluate(() => localStorage.getItem("trace-archive-legacy-owner-v1")), passB);
  await Promise.all([a.close(), b.close()]);
  const fresh = await open();
  const reloaded = await view(fresh);
  assert.equal(reloaded.active, passB);
  assert.deepEqual(reloaded.ids.sort(), ["event-four", "event-other"]);
  assert.deepEqual(await fresh.evaluate((key) => snapshot(key).browsingData.ids.sort(), passA),
    left.stored.browsingData.ids);
  assert.deepEqual(errors, []);
  console.log("Passed: offline two-tab merge, timestamps, draws, reset, stale events, reload, explicit registration, isolation");
} finally {
  await browser.close();
}
