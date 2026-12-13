// Deliberately break image delivery on the local test server, never in production.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";
import images from "../app/data/reader-images.json" with {type:"json"};

const { origin, server } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: {width, height: 844}, deviceScaleFactor: width === 390 ? 2 : 1,
      isMobile: width === 390, reducedMotion: "reduce", serviceWorkers: "block",
    });
    const seen = [], errors = [];
    let allowOriginal = true;
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      Math.random = () => .377;
      localStorage.setItem("trace-archive-passport-seen-v1","yes");
    });
    await page.route("**/*", async route => {
      const { origin: target, pathname } = new URL(route.request().url());
      if (target !== origin) return route.abort();
      if (pathname.startsWith("/api/")) return route.fulfill({json:{found:false, ids:[], traces:[], events:[], items:[]}});
      if (pathname.startsWith("/period-images/") || pathname.includes("ocean-walk-")) {
        seen.push(pathname);
        if (pathname.includes("/reader/") || !allowOriginal) return route.fulfill({status:404,body:""});
      }
      return route.continue();
    });
    await page.goto(origin + "/");
    const cover = page.locator(".ocean-cover img");
    const photo = page.locator(".period-image-primary img");
    await page.locator('.period-image-primary[data-state="ready"]').waitFor();
    await cover.evaluate(img => img.decode());
    assert.ok((await cover.evaluate(img=>img.currentSrc)).endsWith(width === 390 ? "ocean-walk-mobile.webp" : "ocean-walk-4k.webp"));
    assert.equal(seen.filter(x=>x.includes("ocean-walk-")).length, 2);
    assert.ok(Object.hasOwn(images.photos, await photo.getAttribute("src")));
    assert.match(await page.locator(".period-image-controls span").last().innerText(), /\b0\b/);
    await photo.scrollIntoViewIfNeeded();
    const counter = page.locator(".period-image-controls span").last();
    await page.waitForFunction(() => /\b1\b/.test(document.querySelector(".period-image-controls > span").innerText));
    allowOriginal = false;
    const next = page.locator(".period-image-controls button");
    await next.click();
    await page.locator('.period-image-primary.is-unavailable .image-unavailable').waitFor();
    assert.match(await counter.innerText(), /\b1\b/);
    assert.ok(await page.locator(".period-image-primary").getAttribute("href"));
    allowOriginal = true;
    await next.click();
    await page.locator('.period-image-primary[data-state="ready"]').waitFor();
    await page.waitForFunction(() => /\b2\b/.test(document.querySelector(".period-image-controls > span").innerText));
    assert.ok(seen.length <= 8, "No retry loop");
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS: image recovery, visible-only count and continued navigation", width);
  }
} finally {
  await browser.close();
  server.close();
}
