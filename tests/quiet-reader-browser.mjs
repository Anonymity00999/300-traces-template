// Real built assets and a synthetic origin. No reader messages leave Chromium.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";

const dist = await realpath(process.argv[2] || "dist");
const origin = "http://127.0.0.1:38613";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const ctx = await browser.newContext({
    viewport: { width: 320, height: 690 }, hasTouch: true, isMobile: true,
    serviceWorkers: "block", reducedMotion: "reduce",
  });
  ctx.setDefaultTimeout(15000);
  const api = [], letters = [], contributions = [], errors = [];
  await ctx.routeWebSocket("**/*", ws => ws.close());
  await ctx.route("**/*", async route => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin !== origin) return route.abort();
    const path = u.pathname;
    if (path.startsWith("/api/")) {
      api.push(path);
      if (path === "/api/contributions" && req.method() === "POST") {
        const id = req.headers()["x-archive-submission-id"];
        contributions.push(id);
        if (contributions.length === 1) return route.fulfill({ status: 503, json: { error: "unavailable" } });
        if (contributions.length === 2) return route.abort("failed");
        const actual = contributions.length === 3 ? "unrelated" : id;
        return route.fulfill({ json: { accepted: true, id: actual, createdAt: new Date().toISOString() } });
      }
      if (path === "/api/guestbook") {
        const id = req.headers()["x-archive-submission-id"];
        letters.push(id);
        if (letters.length === 1) return route.fulfill({ status: 503, json: { ok: false } });
        const actual = letters.length === 2 ? "wrong-id" : id;
        return route.fulfill({ json: { ok: true, id: actual, createdAt: new Date().toISOString(), trackable: true } });
      }
      return route.fulfill({ json: { items: [], traces: [], events: [], records: [], guestbook: [] } });
    }
    const file = resolve(dist, path === "/" ? "index.html" : "." + decodeURIComponent(path));
    if (!file.startsWith(dist + sep) || req.method() !== "GET") return route.abort();
    return route.fulfill({ path: file }).catch(() => route.abort().catch(() => {}));
  });
  await ctx.addInitScript(() => {
    localStorage.setItem("trace-archive-locale-v1", "en");
    localStorage.setItem("trace-archive-passport-seen-v1", "yes");
  });
  const page = await ctx.newPage();
  page.on("pageerror", err => errors.push(err.message));
  await page.goto(origin + "/watch-room/index.html?room=DEMO");
  await page.locator(".watch-room-shell h1").waitFor();
  assert.equal(await page.locator("form").count(), 0);
  assert.equal(await page.locator(".watch-room-back").getAttribute("href"), "/");
  assert.ok(await page.getByText("The screening room is currently closed.").isVisible());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(api, []);
  console.log("PASS dormant direct room link at 320px, no API");
  await page.clock.install();
  await page.goto(origin);
  await page.locator(".archive-shell.is-ready").waitFor();
  const until = async predicate => {
    const end = Date.now() + 10000;
    while (!predicate()) {
      if (Date.now() > end) throw Error("Missing local test request");
      await page.waitForTimeout(30);
    }
  };
  await until(() => api.includes("/api/community") && api.includes("/api/contributions"));
  const initial = api.slice();
  assert.equal(initial.includes("/api/progress"), false);
  for (let i = 0; i < 10; i++) await page.clock.fastForward(60000);
  await page.waitForTimeout(150);
  assert.deepEqual(api, initial);
  assert.equal(initial.filter(p => p === "/api/community").length, 1);
  assert.equal(initial.filter(p => p === "/api/contributions").length, 1);
  console.log("PASS idle ten minutes, no progress requests, no periodic API");
  await page.locator(".reader-tools summary").click();
  await page.locator(".reader-tools-panel").getByRole("button", { name: "Feedback", exact: true }).click();
  await page.locator('.feedback-dialog [data-star="5"]').click();
  await page.locator(".feedback-dialog textarea").fill("Synthetic test letter");
  await page.locator('.feedback-dialog button[type="submit"]').click();
  const queued = page.getByRole("heading", { name: "Feedback pending" });
  await queued.waitFor();
  await page.getByRole("button", { name: "Retry sending" }).click();
  await until(() => letters.length === 2);
  await page.waitForTimeout(220);
  assert.equal(await queued.isVisible(), true);
  assert.equal(await page.locator(".feedback-received time").count(), 0);
  await page.getByRole("button", { name: "Retry sending" }).click();
  await page.getByRole("heading", { name: "Feedback received" }).waitFor();
  assert.ok(letters[0] && letters.length === 3 && letters.every(id => id === letters[0]));
  assert.equal(await page.locator(".feedback-received time").count(), 1);
  assert.deepEqual(errors, []);
  console.log("PASS 503 and wrong 200 stay pending, explicit retry reuses ID and confirms real receipt");
  await page.keyboard.press("Escape");
  const openForm = async () => {
    if (!(await page.locator(".reader-tools-panel").isVisible())) await page.locator(".reader-tools summary").click();
    await page.locator(".reader-tools-panel").getByRole("button", { name: "Contribute", exact: true }).click();
  };
  await openForm();
  const url = "https://example.org/synthetic-trace";
  const submit = page.locator('.contribution-dialog form button[type="submit"]');
  await page.locator("#contribution-url").fill(url);
  for (let i = 0; i < 3; i++) {
    await submit.click();
    await page.locator("#contribution-error").waitFor();
    assert.equal(await page.locator(".contribution-receipt").count(), 0);
    await page.keyboard.press("Escape");
    await openForm();
    assert.equal(await page.locator("#contribution-url").inputValue(), url);
  }
  await submit.click();
  await page.locator(".contribution-receipt time").waitFor();
  assert.ok(contributions[0] && contributions.length === 4 && contributions.every(id => id === contributions[0]));
  assert.deepEqual(errors, []);
  console.log("PASS 503, lost response, unrelated 200 keep the same draft and contribution ID until confirmed");
  await ctx.close();
} finally {
  await browser.close();
}
