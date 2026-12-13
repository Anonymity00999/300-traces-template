// node tests/water-light-browser.mjs [dist] — local assets only, anonymous API fixtures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";
import { ARCHIVE_CONFIG } from "../app/data/archive-config.ts";

const directory = process.env.WATER_SHOTS;
if (directory) await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", args: ["--disable-background-networking", "--mute-audio"] });
const { origin, server } = await serve(process.argv[2] || "dist");
const errors = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 1050 },
    deviceScaleFactor: directory ? 2 : 1,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort("blockedbyclient");
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const data = {
      "/api/progress": { found: false, ids: [] },
      "/api/community": { traces: [], guestbook: [], events: [], media: [] },
      "/api/contributions": { items: [] },
    };
    return route.fulfill({ json: data[url.pathname] || {} });
  });
  await context.addInitScript(() => {
    Math.random = () => .865;
    for (const event of ["click", "auxclick"]) {
      document.addEventListener(event, (e) => {
        if (e.target.closest("a")) e.preventDefault();
      }, true);
    }
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.setDefaultTimeout(6000);
  await page.goto(origin);
  const eddy = page.locator(".river-eddy-near");
  const opacity = () => eddy.evaluate((element) => Number(getComputedStyle(element).opacity));
  const names = () => page.locator(".river-name-set").first().innerText();
  const original = await names();
  const river = page.locator(".trace-river");
  const offset = await river.evaluate((el) => {
    const center = (node) => {
      const box = node.getBoundingClientRect();
      return box.y + box.height / 2;
    };
    return center(el.querySelector(".river-name")) - center(el.querySelector(".river-stage"));
  });
  assert.ok(Math.abs(offset) < 2, "static names stay between the two banks");
  if (directory) await river.screenshot({ path: join(directory, "river-before.png") });
  const dates = ARCHIVE_CONFIG.period.dates;
  const selected = page.locator('.period-timeline [aria-selected="true"]');
  const colors = new Set();
  const washes = new Set();
  const period = page.locator(".period-section");
  for (const [index, date] of dates.entries()) {
    // Reproducible sample photos for the optional previews.
    if (index === 3) await page.evaluate(() => { Math.random = () => .3729; });
    if (index === 6) await page.evaluate(() => { Math.random = () => .58; });
    if (index) await selected.press("ArrowRight");
    else await page.locator("#date-tab-" + date).click();
    assert.equal(await selected.getAttribute("id"), "date-tab-" + date);
    colors.add(await selected.evaluate((tab) => getComputedStyle(tab).backgroundColor));
    const wash = await period.evaluate((el) => getComputedStyle(el, "::before").backgroundImage);
    assert.match(wash, /radial-gradient/);
    washes.add(wash);
    if (directory && [0, 3, 6].includes(index)) {
      await selected.blur();
      await page.locator('.period-image-primary[data-state="ready"] img').waitFor();
      await period.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
      const top = await period.boundingBox();
      const bottom = await page.locator(".period-image-layer").boundingBox();
      await page.screenshot({
        path: join(directory, date + ".png"),
        clip: { x: top.x - 24, y: top.y, width: top.width + 48, height: bottom.y + bottom.height - top.y + 18 },
      });
    }
  }
  assert.equal(colors.size, 7);
  assert.equal(washes.size, 7);
  await page.locator(".period-article-refresh").click();
  assert.equal(await opacity(), 0, "date changes and draws do not count");
  const links = page.locator(".period-fragment-main");
  await links.first().click();
  const first = await opacity();
  assert.ok(first > 0);
  await links.first().click();
  assert.equal(await opacity(), first, "same link, no extra wake");
  await links.nth(1).click({ button: "middle" });
  assert.ok(await opacity() > first);
  assert.equal(await names(), original, "no name acquires a private reading marker");
  assert.equal(await eddy.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
  assert.equal(await page.locator(".river-surface").getAttribute("aria-hidden"), "true");
  const restored = await opacity();
  await page.reload();
  await page.waitForFunction((value) => {
    const el = document.querySelector(".river-eddy-near");
    return el && Number(getComputedStyle(el).opacity) === value;
  }, restored);
  if (directory) {
    // Use the isolated visitor and the same actions as a normal reader.
    for (const date of dates) {
      await page.locator("#date-tab-" + date).click();
      for (const link of await links.all()) await link.click();
    }
    await selected.press("Home");
    await river.screenshot({ path: join(directory, "river-after.png") });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator(".river-pause").click();
  assert.equal(await eddy.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
  await page.setViewportSize({ width: 360, height: 800 });
  await selected.press("End");
  assert.equal(await selected.getAttribute("id"), "date-tab-" + dates.at(-1));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await eddy.isVisible(), false);
  assert.ok(await selected.isVisible());
  assert.deepEqual(errors, []);
  console.log("Seven palettes, keyboard navigation, distinct openings, local restore, pause, reduced motion and forced colors passed.");
} finally {
  await browser.close();
  server.close();
}
