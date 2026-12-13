// Use local fixtures. Hold the main module to prove the clock and the right
// cover can appear before JS. A stalled module must not start another clock.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";
import images from "../app/data/reader-images.json" with { type: "json" };

const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const errors = [];
async function openPage(width, deviceScaleFactor) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, deviceScaleFactor, isMobile: width < 580,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(9000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { items: [], traces: [], events: [] } });
    return route.continue();
  });
  return page;
}
try {
  for (const [width, scale, crop, pixels] of [
    [390, 3, "mobile", 1456], [1920, 1, "4k", 1920], [1440, 2, "4k", 2880],
  ]) {
    const page = await openPage(width, scale);
    const covers = [];
    const expected = images.covers[crop].find(item => item.width === pixels).url;
    page.on("request", r => {
      if (r.url().includes("ocean-walk-")) covers.push(new URL(r.url()).pathname);
    });
    let resume;
    const release = new Promise(resolve => { resume = resolve; });
    await page.route("**/assets/main-*.js", async route => { await release; await route.continue(); });
    try {
      await page.goto(origin, { waitUntil: "commit" });
      await page.locator(".boot-fallback .startup-clock").waitFor();
      await page.waitForFunction(path => performance.getEntriesByName(location.origin + path).length > 0, expected);
      assert.deepEqual(covers, [expected]);
      assert.equal(await page.locator(".archive-shell").count(), 0);
      await page.waitForFunction(() => performance.now() - performance.getEntriesByType("navigation")[0].responseStart > 400);
      await page.evaluate(() => {
        window.restarted = false;
        new MutationObserver(() => {
          if (document.querySelector(".archive-shell.is-loading, #root > .startup-screen")) window.restarted = true;
        }).observe(document.getElementById("root"), { childList: true, subtree: true });
      });
    } finally { resume(); }
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.locator(".ocean-cover img").evaluate(node => node.decode());
    assert.equal(await page.evaluate(() => window.restarted), false);
    assert.deepEqual(covers, [expected]);
    await page.close();
    console.log("PASS first clock, single early cover and no restart", width, scale, pixels);
  }
  for (const entry of ["instruction-library", "watch-room"]) {
    const page = await openPage(390, 2);
    const paths = [];
    page.on("request", r => paths.push(new URL(r.url()).pathname));
    await page.goto(origin + "/" + entry + "/index.html");
    await page.locator("." + entry + "-shell h1").waitFor();
    assert.deepEqual(paths.filter(path => /ocean-walk-|\/assets\/(main|translations)-|\/archive-data\/|\/period-images\//.test(path)), []);
    console.log("PASS independent entry", entry);
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
