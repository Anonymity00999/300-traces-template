// Exercise the built worker in a real browser, with no production services.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

const directory = resolve(process.argv[2] || "dist");
const worker = await readFile(resolve(directory, "reader-sw.js"), "utf8");
const index = await readFile(resolve(directory, "index.html"), "utf8");
const expected = JSON.parse(await readFile(resolve(directory, "version.json"), "utf8")).traceCount;
const pass = "offline-reader-example-A";
const remoteId = "event-offline-other-device";
const { server, origin } = await serve(directory);
const [serveFile] = server.listeners("request");
const requests = new Map();
let offline = false, revision = "current", writes = 0;
let saved;
let homepageMode = "normal";
server.removeListener("request", serveFile);
server.on("request", async (req, res) => {
  if (offline) return res.destroy();
  const path = new URL(req.url, origin).pathname;
  res.setHeader("Cache-Control", "no-store");
  if (path === "/reader-sw.js") {
    const replacement = worker.replace(/const version = "[\da-f]+";/, 'const version = "test-' + revision + '";');
    const code = revision === "current" ? worker : revision === "broken"
      ? replacement.replaceAll("/assets/main-", "/assets/missing-")
      : replacement.replace("<head>", "<head><meta name=edition content=offline>");
    return res.writeHead(200, { "Content-Type": "application/javascript" }).end(code);
  }
  if (path === "/api/progress" && req.method === "POST") {
    let raw = "";
    for await (const part of req) raw += part;
    const input = JSON.parse(raw);
    const json = (status, data) =>
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    if (input.key !== pass) return json(403, {});
    if (input.action === "read") return json(200, saved || { found: false, ids: [] });
    writes++;
    if (writes === 1) return json(503, { error: "temporary" });
    if (writes === 2) return json(200, { found: true, ids: [] }); // Incomplete acknowledgement.
    saved = { found: true, ids: [remoteId, ...input.ids], readingTime: input.readingTime };
    return json(200, saved);
  }
  if (path.startsWith("/api/")) {
    return res.writeHead(200, { "Content-Type": "application/json" }).end('{"items":[],"traces":[],"events":[]}');
  }
  if (path === "/" && homepageMode !== "normal") {
    const mode = homepageMode;
    console.log("Local homepage test", mode);
    const reply = () => res.writeHead(mode === "denied" ? 403 : 200,
      { "Content-Type": "text/html" }).end("<title>network " + mode + "</title>");
    if (mode === "denied") return reply();
    const timer = setTimeout(reply, mode === "slow" ? 8000 : 2500);
    res.once("close", () => clearTimeout(timer));
    return;
  }
  if (path === "/" && revision === "next") {
    return res.writeHead(200, { "Content-Type": "text/html" }).end(index.replace("<head>", "<head><meta name=edition content=network>"));
  }
  if (path.startsWith("/assets/") || path.startsWith("/media/reader/") || path.startsWith("/period-images/")) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    requests.set(path, (requests.get(path) || 0) + 1);
  }
  if (path.endsWith(".webp") && /^\/(?:period-images|media)\/(?:reader\/)?[\w.-]+\.webp$/.test(path)) {
    try {
      const data = await readFile(directory + path);
      return res.writeHead(200, { "Content-Type": "image/webp" }).end(data);
    } catch { return res.writeHead(404).end(); }
  }
  return serveFile(req, res);
});

const browser = await chromium.launch({
  headless: true, channel: "chrome",
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
});
try {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  await context.addInitScript(({ origin, pass }) => {
    if (location.origin !== origin) return;
    localStorage.setItem("trace-archive-passport-v1", pass);
    localStorage.setItem("trace-archive-passport-seen-v1", "yes");
    // Exercise the app's actual opening handler without navigating to a third party.
    document.addEventListener("click", event => {
      if (event.target.closest(".trace-card a.open-button")) event.preventDefault();
    }, true);
  }, { origin, pass });

  async function open() {
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    await page.goto(origin + "/", { waitUntil: "load" });
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const counts = await page.locator(".type-count").allTextContents();
    assert.equal(counts.slice(0, 3).reduce((n, text) => n + Number(text.split("/")[1]), 0), expected);
    return page;
  }
  async function inventory(page) {
    return page.evaluate(async () => {
      const names = (await caches.keys()).filter(key => key.startsWith("300-traces-reader-v1-"));
      const assets = await Promise.all(names.map(async key => (await (await caches.open(key)).keys())
        .map(request => request.url)));
      return { names, urls: assets.flat() };
    });
  }
  async function update(page) {
    return page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const pending = new Promise(resolve => {
        registration.addEventListener("updatefound", () => {
          const next = registration.installing;
          next.addEventListener("statechange", () => {
            if (["installed", "redundant"].includes(next.state)) resolve(next.state);
          });
        }, { once: true });
      });
      await registration.update();
      return Promise.race([pending, new Promise((_, reject) =>
        setTimeout(() => reject(Error("No installed or failed worker update")), 10000))]);
    });
  }
  const first = await open();
  const cover = await first.locator(".ocean-cover img").evaluate(el => el.currentSrc);
  const photo = await first.locator(".period-image-primary img").evaluate(el => el.currentSrc);
  await first.waitForFunction(async ([cover, photo]) =>
    !!(await caches.match(cover)) && !!(await caches.match(photo)), [cover, photo]);
  const initial = await inventory(first);
  assert.equal(initial.names.length, 1);
  assert.ok(initial.urls.some(url => url.includes("/assets/main-")));
  assert.ok(initial.urls.some(url => url.includes("/assets/translations-")));
  for (const url of initial.urls) {
    assert.equal(new URL(url).origin, origin);
    if (url !== cover && url !== photo) assert.match(new URL(url).pathname, /^\/assets\/[\w.-]+\.(?:css|js)$/);
    assert.doesNotMatch(url, /review|watch-room|\/api\//i);
  }
  assert.ok([...requests.values()].every(n => n === 1), "Offline setup duplicated a first-view request");
  console.log("Installed public assets:", initial.urls.length, "no repeat transfers");
  await first.close();
  // Leave the server connected but stall HTML. The complete public edition
  // should start without waiting for the eight-second network response.
  homepageMode = "slow";
  const revisit = await context.newPage();
  const backup = await revisit.goto(origin + "/", { timeout: 6000, waitUntil: "commit" });
  assert.ok(backup.fromServiceWorker());
  assert.equal(backup.headers()["cache-control"], "no-store");
  await revisit.locator(".archive-shell.is-ready").waitFor({ timeout: 6000 });
  assert.equal(await revisit.evaluate(() => navigator.onLine), true);
  console.log("PASS stalled revisit: cached shell in", await revisit.evaluate(() =>
    Math.round(performance.getEntriesByType("navigation")[0].responseStart)), "ms");
  homepageMode = "denied";
  const refused = await revisit.goto(origin + "/");
  assert.equal(refused.status(), 403, await refused.text().then(html => html.slice(0, 90)));
  homepageMode = "query";
  await revisit.goto(origin + "/?edition=example");
  assert.equal(await revisit.title(), "network query");
  homepageMode = "partial";
  const key = initial.urls.find(url => url.includes("/assets/main-"));
  await revisit.evaluate(async ({ cacheName, key }) => {
    const cache = await caches.open(cacheName);
    const response = await cache.match(key);
    await cache.put("/partial-test-copy", response);
    await cache.delete(key);
  }, { cacheName: initial.names[0], key });
  await revisit.goto(origin + "/");
  assert.equal(await revisit.title(), "network partial");
  await revisit.evaluate(async ({ cacheName, key }) => {
    const cache = await caches.open(cacheName);
    await cache.put(key, await cache.match("/partial-test-copy"));
    await cache.delete("/partial-test-copy");
  }, { cacheName: initial.names[0], key });
  homepageMode = "refresh";
  await revisit.reload();
  assert.equal(await revisit.title(), "network refresh");
  homepageMode = "normal";
  await revisit.close();
  console.log("PASS network refusal, query, partial cache and explicit refresh bypass the deadline");
  offline = true;
  await context.setOffline(true);
  const second = await open();
  await second.locator(".ocean-cover img").evaluate(el => el.decode());
  await second.locator(".language-switch").click();
  await second.locator("html[lang=en]").waitFor();
  await second.locator(".encounter-section .draw-button").click();
  await second.locator(".trace-card a.open-button").click();
  const snapshot = page => page.evaluate(pass =>
    JSON.parse(localStorage.getItem("trace-archive-personal-v3:" + pass)), pass);
  await second.waitForFunction(() => document.querySelector(".progress-total strong").textContent === "1");
  const prior = await snapshot(second);
  assert.equal(prior.browsingData.ids.length, 1);
  assert.equal(writes, 0);
  await second.close();
  const third = await open();
  const sync = third.locator(".progress-meta span").last();
  await third.getByText("Waiting to sync", { exact: true }).waitFor();
  assert.deepEqual((await snapshot(third)).browsingData.ids, prior.browsingData.ids);
  assert.equal(await third.evaluate(() => fetch("/api/private").then(() => false, () => true)), true);
  offline = false;
  await context.setOffline(false);
  await third.getByText("Progress synced", { exact: true }).waitFor({ timeout: 23000 });
  assert.equal(writes, 3);
  assert.deepEqual(saved.readingTime, prior.readingTime);
  assert.deepEqual((await snapshot(third)).browsingData.ids.sort(), saved.ids.slice().sort());
  assert.equal(await sync.innerText(), "Progress synced");
  await third.evaluate(async () => {
    await fetch("/api/private?code=fixture");
    await fetch("/api/progress", { method: "POST", body: JSON.stringify({ key: "another-reader" }) });
    navigator.serviceWorker.controller.postMessage({ image: "/api/private" });
    navigator.serviceWorker.controller.postMessage({ image: "/review" });
  });
  assert.deepEqual((await inventory(third)).names, initial.names);
  assert.deepEqual((await inventory(third)).urls.sort(), initial.urls.sort());
  console.log("PASS offline reopen, bilingual archive, failed and partial writes, reconnection and merged progress");

  revision = "broken";
  assert.equal(await update(third), "redundant");
  assert.deepEqual((await inventory(third)).names, initial.names);
  assert.deepEqual((await inventory(third)).urls.sort(), initial.urls.sort());
  revision = "next";
  assert.equal(await update(third), "installed");
  await third.close();
  const fourth = await open();
  assert.equal(await fourth.locator("meta[name=edition]").getAttribute("content"), "network");
  await fourth.waitForFunction(() => caches.keys().then(names => names.includes("300-traces-reader-v1-test-next")));
  assert.deepEqual((await inventory(fourth)).names, ["300-traces-reader-v1-test-next"]);
  offline = true;
  await context.setOffline(true);
  await fourth.reload();
  await fourth.locator(".archive-shell.is-ready").waitFor();
  assert.equal(await fourth.locator("meta[name=edition]").getAttribute("content"), "offline");
  assert.equal((await fourth.goto(origin + "/review/").catch(() => null))?.ok() ?? false, false);
  console.log("PASS failed worker update retained last edition, fresh online document and renewed offline edition");
} finally {
  await browser.close();
  server.close();
}
