// Run after building with node tests/completion-browser.mjs dist.
// All API responses, progress writes and outbound pages stay in this test.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import { PERIOD_EVENTS } from "../app/data/period-events.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { SCRATCH_FILMS, SCRATCH_FILMS_ENABLED } from "../app/data/scratch-films.ts";
import { normalizeRelatedLinks } from "../app/data/site-settings.ts";
import { serve } from "./serve-build.mjs";

const data = async file => JSON.parse(await readFile(new URL("../app/data/" + file, import.meta.url), "utf8"));
const [snapshot, ...parts] = await Promise.all([
  data("public-snapshot.json"),
  ...[0, 1, 2].map(n => data("trace-data-" + n + ".json")),
]);
const links = normalizeRelatedLinks(snapshot.settings.relatedLinks).filter(item => item.enabled !== false);
const lastLink = links.find(item => item.kind === "work" && item.activityRole !== "related");
assert.ok(lastLink, "Expected an independently openable related work");
const approved = item => item.status === "approved";
const ids = [
  ...parts.flat().map(item => "trace-" + (item.sourceId || item.id)),
  ...PERIOD_IMAGES.filter(approved).map(item => "image-" + item.id),
  ...PERIOD_AUDIO.filter(approved).map(item => "audio-" + item.id),
  ...PERIOD_EVENTS.map(item => "event-" + item.id),
  "film-main",
  ...(SCRATCH_FILMS_ENABLED ? SCRATCH_FILMS.map(item => "film-" + item.id) : []),
  ...links.map(item => "link-" + item.id),
];
assert.equal(new Set(ids).size, ids.length, "The fixture must cover unique reading IDs");
const targetUrl = new URL(lastLink.url);
targetUrl.hash = "";
const groups = ["idea", "article", "answer", "image", "event", "audio", "film", "link", "all"];
const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio", "--disable-background-networking"] });

async function reader({ mobile = false, reduced = false, last = false } = {}, run) {
  const context = await browser.newContext({
    viewport: { width: mobile ? 320 : 1280, height: mobile ? 760 : 820 },
    isMobile: mobile, hasTouch: mobile, serviceWorkers: "block",
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  const errors = [], api = [], bundles = [];
  const initial = last ? ids.filter(id => id !== "link-" + lastLink.id) : ids;
  let record = { found: true, ids: initial, readingTime: {} };
  try {
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin !== origin) {
        if (req.isNavigationRequest() && req.method() === "GET" && url.href === targetUrl.href)
          return route.fulfill({ contentType: "text/html", body: "<title>Local work</title>" });
        return route.abort();
      }
      if (/^\/assets\/completion-art-.*\.js$/.test(path)) bundles.push(path);
      if (path.startsWith("/api/")) {
        api.push(req.method() + " " + path);
        if (path === "/api/progress" && req.method() === "POST") {
          const body = req.postDataJSON();
          if (body.action !== "read") record = { found: true, ids: body.ids, readingTime: body.readingTime };
          return route.fulfill({ json: record });
        }
        if (req.method() !== "GET") errors.push("Unexpected write to " + path);
        return route.fulfill({ json: { traces: [], events: [], items: [], guestbook: [] } });
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(locale => {
      if (window !== window.top) return;
      if (!localStorage.getItem("trace-archive-locale-v1")) localStorage.setItem("trace-archive-locale-v1", locale);
      localStorage.setItem("trace-archive-passport-v1", "completion-fixture-pass");
      window.scenes = [];
      let prior;
      new MutationObserver(() => {
        const kind = document.querySelector(".completion-scene")?.dataset.kind;
        if (kind && kind !== prior) window.scenes.push(kind);
        prior = kind;
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-kind"] });
    }, mobile ? "en" : "zh");
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.locator('.progress-track[aria-valuenow="' + initial.length + '"]').waitFor();
    assert.equal(await page.locator(".progress-section").count(), 1, "Only one progress section may survive pass hydration");
    assert.equal(await page.locator(".progress-track").getAttribute("aria-valuemax"), String(ids.length));
    await page.waitForTimeout(350);
    assert.deepEqual(await page.evaluate(() => window.scenes), [], "Restoring progress should be silent");
    assert.equal(bundles.length, 0, "Animation code must stay out of the initial download");
    assert.equal(await page.locator(".completion-replay").count(), last ? groups.length - 2 : groups.length);
    const replay = kind => page.locator(kind === "all" ? 'button.completion-replay[data-replay="all"]' :
      '.type-progress[data-group="' + kind + '"] button.completion-replay');
    const scene = kind => page.locator('[role="status"] .completion-scene[data-kind="' + kind + '"]');
    const clear = () => page.locator(".completion-scene").waitFor({ state: "detached", timeout: 20000 });
    const activate = loc => mobile ? loc.tap() : loc.click();
    await run({ page, replay, scene, clear, activate, api, bundles, saved: () => record });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

// Read painted pixels rather than treating a mounted, blank canvas as a scene.
async function movingFrame(scene) {
  await scene.locator("canvas").first().waitFor();
  return scene.evaluate(async element => {
    const source = element.querySelector("canvas");
    const sample = document.createElement("canvas");
    sample.width = 64;
    sample.height = 48;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    let first;
    const deadline = performance.now() + 4000;
    while (element.isConnected && performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (!source.width || !source.height) continue;
      ctx.clearRect(0, 0, 64, 48);
      ctx.drawImage(source, 0, 0, 64, 48);
      const pixels = new Uint32Array(ctx.getImageData(0, 0, 64, 48).data.buffer);
      if (new Set(pixels).size < 3) continue;
      const hash = pixels.reduce((h, p) => Math.imul(h ^ p, 16777619), 2166136261);
      if (first === undefined) first = hash;
      else if (hash !== first) return first;
    }
    throw Error("No two distinct painted frames for " + element.dataset.kind);
  });
}

try {
  await reader({}, async ({ page, replay, scene, clear, activate, api, bundles }) => {
    const signatures = new Set(), baseline = api.slice();
    for (const kind of groups) {
      const button = replay(kind);
      assert.ok((await button.getAttribute("aria-label"))?.trim(), "A replay must have a name");
      if (kind === "idea") await button.press("Enter");
      else await activate(button);
      await scene(kind).waitFor();
      assert.match(await scene(kind).innerText(), ["film","audio","all"].includes(kind) ? /已全部打开/ : /已完成/);
      signatures.add(await movingFrame(scene(kind)));
      assert.equal(bundles.length, 1, "All replays share a single lazy animation bundle");
      await page.keyboard.press("Escape");
      await clear();
    }
    assert.equal(signatures.size, groups.length, "Every scene needs a distinct painted frame");
    assert.deepEqual(await page.evaluate(() => window.scenes), groups);
    assert.deepEqual(api, baseline, "Replays must not contact a backend");
    console.log("PASS zh all eight groups and total, painted frames, lazy loading, Escape, no API traffic");
  });
  await reader({ mobile: true, reduced: true }, async ({ page, replay, scene, clear, activate, api, bundles }) => {
    const baseline = api.slice();
    for (const kind of groups) {
      await activate(replay(kind));
      await scene(kind).waitFor();
      const caption = scene(kind).locator(".completion-caption");
      assert.match(await caption.innerText(), ["film","audio","all"].includes(kind) ? /All opened/ : /Complete/, "Reduced motion retains a visible message");
      assert.ok(await caption.evaluate(el => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return left >= -1 && right <= innerWidth + 1 && top >= 0 && bottom <= innerHeight;
      }));
      assert.equal(await scene(kind).locator("canvas:visible").count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.keyboard.press("Escape");
      await clear();
    }
    assert.equal(bundles.length, 0, "Static messages need no animation code");
    assert.deepEqual(api, baseline);
    console.log("PASS en 320px touch replay, reduced motion, no dynamic bundle or API traffic");
  });
  await reader({ mobile: true, last: true }, async ({ page, replay, scene, clear, activate, api, bundles, saved }) => {
    assert.ok(!await replay("link").isVisible() && !await replay("all").isVisible());
    const baseline = api.length;
    await activate(page.locator(".secondary-toggle"));
    const source = page.locator(".related-links-work a.related-activity-open").first();
    assert.equal(await source.getAttribute("href"), lastLink.url);
    // A headless popup may leave its opener visible. Make the handoff
    // deterministic while preserving the genuine click and popup.
    await source.evaluate(link => link.addEventListener("click", () => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    }, { once: true }));
    const [popup] = await Promise.all([page.waitForEvent("popup"), activate(source)]);
    await popup.waitForLoadState("domcontentloaded");
    assert.equal(await popup.title(), "Local work");
    await replay("all").waitFor({ state: "attached" });
    assert.deepEqual(await page.evaluate(() => window.scenes), [], "Wait for the reader to return");
    assert.equal(bundles.length, 0);
    await popup.close();
    await page.bringToFront();
    await page.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await scene("link").waitFor();
    await movingFrame(scene("link"));
    await scene("all").waitFor({ timeout: 20000 });
    await movingFrame(scene("all"));
    await clear();
    assert.deepEqual(await page.evaluate(() => window.scenes), ["link", "all"]);
    assert.equal(bundles.length, 1);
    assert.deepEqual(api.slice(baseline), [], "Returning to the tab must not flush the batch");
    const pending = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("trace-archive-personal-v3:completion-fixture-pass")));
    assert.ok(pending.browsingData.ids.includes("link-" + lastLink.id));
    assert.ok(!saved().ids.includes("link-" + lastLink.id));
    await activate(page.locator(".progress-section .sync-now:enabled"));
    await page.getByText("Progress synced", { exact: true }).waitFor();
    assert.deepEqual(api.slice(baseline), ["POST /api/progress"]);
    assert.ok(saved().ids.includes("link-" + lastLink.id));
    await activate(page.locator(".language-switch"));
    await page.locator('.archive-shell[lang="zh-CN"]').waitFor();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => window.scenes), ["link", "all"]);
    await page.reload({ waitUntil: "domcontentloaded" });
    await replay("all").waitFor();
    assert.equal(await page.locator(".progress-section").count(), 1, "Reload must not duplicate the progress section");
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => window.scenes), []);
    assert.equal(bundles.length, 1, "Reloading completed progress must not reimport the scene");
    console.log("PASS en final link, group before total, natural finish, no replay on language switch or reload");
  });
} finally {
  await browser.close();
  server.close();
}
