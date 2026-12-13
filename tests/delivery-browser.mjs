import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

const { origin, server } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({channel: "chrome", headless: true});
try {
  for (const lang of ["zh", "en"]) {
    const page = await browser.newPage({viewport: {width: 390, height: 790}, deviceScaleFactor: 2, isMobile: true,
      reducedMotion: "reduce", serviceWorkers: "block"});
    const photos = [], covers = [], errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(lang => {
      Object.defineProperty(navigator, "connection", {value: {saveData: true}});
      localStorage.setItem("trace-archive-locale-v1", lang);
      localStorage.setItem("trace-archive-passport-seen-v1","yes");
    }, lang);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith("/api/")) return route.fulfill({json:{found:false,ids:[],items:[],traces:[],events:[]}});
      if (url.pathname.startsWith("/period-images/")) photos.push(url.pathname);
      if (url.pathname.includes("ocean-walk-")) covers.push(url.pathname);
      return route.continue();
    });
    await page.goto(origin);
    await page.locator(".archive-shell.is-ready").waitFor();
    const card = page.locator(".period-image-primary img");
    await card.waitFor({state:"attached"});
    await page.locator(".ocean-cover img").evaluate(el => el.decode());
    assert.equal(covers.length,1);
    assert.equal(await card.getAttribute("src"), null);
    assert.deepEqual(photos, []);
    await card.scrollIntoViewIfNeeded();
    await page.locator('.period-image-primary[data-state="ready"]').waitFor();
    await card.evaluate(el => el.decode());
    assert.equal(photos.length,1);
    assert.deepEqual(errors, []);
    console.log("PASS", lang, "one cover only, selected photo on approach");
    await page.close();
  }
} finally { await browser.close(); server.close(); }
