import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

const target = process.argv[2] || "dist";
const settings = {};
const { server, origin } = await serve(target);
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});

async function exercise(lang) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 930 }, serviceWorkers: "block",
    reducedMotion: "no-preference", deviceScaleFactor: 1,
  });
  const errors = [];
  try {
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/api/site-settings") return route.fulfill({ json: settings });
      if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {
        traces: [], items: [], events: [], found: false, ids: [], readingTime: {}, guestbook: [],
      } });
      if (route.request().method() !== "GET") return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message.slice(0, 190)));
    page.setDefaultTimeout(12000);
    await page.addInitScript(locale => {
      localStorage.setItem("trace-archive-locale-v1", locale);
      const probe = window.clockProbe = { draws: 0, ink: 0, names: new Set(), center: false, outside: false };
      const draw = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        if (this.canvas.classList?.contains("spatial-canvas")) {
          probe.draws++;
          // The renderer clamps long frames. Use its same clock under software WebGL.
          const now = performance.now();
          if (probe.started) probe.elapsed += Math.min(100, now - probe.last);
          probe.last = now;
        }
        return draw.apply(this, args);
      };
      probe.begin = () => {
        probe.started = performance.now();
        probe.last = probe.started;
        probe.elapsed = 0;
        probe.bounds = document.querySelector(".spatial-clock-stage").getBoundingClientRect();
      };
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (label, x, y, ...args) {
        const c = this.canvas;
        if (probe.started && c.classList?.contains("clock-names") && this.globalAlpha > 0.025) {
          probe.names.add(label);
          const b = probe.bounds, t = this.getTransform();
          const px = (t.a*x + t.c*y + t.e) * innerWidth/c.width;
          const py = (t.b*x + t.d*y + t.f) * innerHeight/c.height;
          const dx = Math.abs(px-b.left-b.width/2), dy = Math.abs(py-b.top-b.height/2);
          if (dx < b.width*.31 && dy < b.height*.32) probe.center = true;
          if (px > 0 && py > 0 && px < innerWidth && py < innerHeight &&
            (dx > b.width/2+3 || dy > b.height/2+3) && !probe.outside) {
            probe.outside = true;
            probe.outsideAt = probe.elapsed;
          }
        }
        return fill.call(this, label, x, y, ...args);
      };
      // Sample the rendered portal without exporting screenshots or full-size PNGs.
      let preview;
      probe.sample = () => {
        const c = document.querySelector("body > canvas.clock-names");
        if (!c || !c.width || !c.height || !c.getClientRects().length || getComputedStyle(c).opacity === "0") return 0;
        if (!preview) {
          const surface = document.createElement("canvas");
          surface.width = 320;
          surface.height = 192;
          preview = surface.getContext("2d", {willReadFrequently:true});
          preview.imageSmoothingQuality = "high";
        }
        preview.clearRect(0, 0, 320, 192);
        preview.drawImage(c, 0, 0, 320, 192);
        const pixels = preview.getImageData(0, 0, 320, 192).data;
        let count = 0, hash = 2166136261;
        for (let i = 3; i < pixels.length; i += 4) {
          if (pixels[i] > 2) count++;
          hash = Math.imul(hash ^ pixels[i], 16777619);
        }
        return count >= 4 ? hash : 0;
      };
      probe.painted = () => probe.sample() !== 0;
      probe.freeze = () => {
        probe.ink = probe.sample();
        probe.pose = document.querySelector(".spatial-glass").style.cssText;
        probe.at = probe.draws;
      };
      probe.unchanged = () => probe.ink === probe.sample() &&
        probe.pose === document.querySelector(".spatial-glass").style.cssText && probe.draws === probe.at;
    }, lang);
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator(".archive-shell.is-ready").waitFor();
    const stage = page.locator(".spatial-clock-stage");
    const contact = stage.locator(".spatial-clock-contact");
    const pause = stage.locator(".spatial-clock-pause");
    const reset = stage.locator(".spatial-clock-reset");
    const canvas = page.locator("body > canvas.clock-names");
    const ink = () => page.evaluate(() => clockProbe.painted());
    await stage.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await stage.locator('.spatial-glass[data-renderer="webgl"][data-motion="running"]').waitFor();
    await page.waitForFunction(() => clockProbe.draws >= 3);
    await page.locator(".river-name").first().waitFor({state:"attached"});
    assert.ok((await page.locator(".river-name").count()) > 4);
    assert.match(await contact.getAttribute("aria-label"), lang === "zh" ? /时钟/ : /clock/i);
    assert.equal(await ink(), false, "ordinary clock starts without names");

    await contact.hover();
    await page.waitForTimeout(630);
    assert.equal(await ink(), false, "quick crossing must not reveal the names");
    await page.mouse.move(15, 360);
    await page.waitForTimeout(3540);
    assert.equal(await ink(), false, "leaving early must cancel the pending reveal");

    await contact.hover();
    await page.evaluate(() => clockProbe.begin());
    await page.waitForTimeout(1380);
    assert.equal(await ink(), false, "ripples should precede the names");
    await page.waitForFunction(() => clockProbe.painted(), undefined, { polling: 145, timeout: 28000 });
    await page.waitForFunction(() => (clockProbe.elapsed >= 5000 && clockProbe.outside) || clockProbe.elapsed > 8100,
      undefined, { polling: 125, timeout: 30000 });
    const spread = await page.evaluate(() => ({
      count: clockProbe.names.size, center: clockProbe.center, outsideAt: clockProbe.outsideAt,
    }));
    assert.ok(spread.center && spread.count >= 2 && spread.outsideAt <= 8000,
      "expected visible names at the clock and beyond its edge by 8s " + JSON.stringify(spread));
    assert.equal(await ink(), true);
    assert.equal(await canvas.getAttribute("aria-hidden"), "true");
    assert.ok(await canvas.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return getComputedStyle(el).pointerEvents === "none" && el.width > 0 && el.height > 0 &&
        Math.abs(rect.left) <= 1 && Math.abs(rect.top) <= 1 &&
        Math.abs(rect.width - innerWidth) <= 1 && Math.abs(rect.height - innerHeight) <= 1;
    }), "name layer should fill the viewport and leave controls clickable");
    for (const ctrl of [pause, reset]) {
      assert.ok(await ctrl.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
      }), "clock button covered by portal");
    }
    await pause.hover();
    await page.waitForTimeout(250);
    assert.ok(await ink(), "moving to the pause control must not dismiss the effect");
    await pause.click();
    await stage.locator('[aria-pressed="true"].spatial-clock-pause').waitFor();
    await stage.locator('.spatial-glass[data-motion="static"]').waitFor();
    await page.waitForTimeout(260);
    assert.ok(await ink(), "moving to pause erased the names");
    await page.evaluate(() => clockProbe.freeze());
    await page.mouse.move(20, 320);
    await page.waitForTimeout(680);
    assert.ok(await page.evaluate(() => clockProbe.unchanged()), "names or clock changed while paused");

    await pause.press("Space");
    await page.waitForFunction(() => clockProbe.draws > clockProbe.at && clockProbe.painted() &&
      clockProbe.sample() !== clockProbe.ink,
      undefined, { polling: 120, timeout: 6400 });
    await pause.press("Enter");
    await stage.locator('[aria-pressed="true"].spatial-clock-pause').waitFor();
    assert.ok(await ink(), "the second pause should retain the effect");
    await reset.press("Enter");
    await stage.locator('[aria-pressed="false"].spatial-clock-pause').waitFor();
    await stage.locator('.spatial-glass[data-motion="running"]').waitFor();
    assert.equal(await ink(), false, "reset left visible names");
    await page.waitForTimeout(3550);
    assert.equal(await ink(), false, "reset automatically restarted the reveal");

    await page.setViewportSize({ width: 320, height: 750 });
    await stage.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    for (const ctrl of [pause, reset]) if (await ctrl.isVisible()) {
      const box = await ctrl.boundingBox();
      assert.ok(box && box.x >= -1 && box.x + box.width <= 321 && box.height >= 40 && box.width >= 40,
        "narrow clock control out of reach");
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await stage.locator('.spatial-glass[data-motion="static"]').waitFor();
    await contact.hover();
    await page.waitForTimeout(3600);
    assert.equal(await ink(), false, "reduced motion cannot trigger the effect");
    assert.deepEqual(errors, []);
    console.log("PASS", lang, "clock fountain full viewport, hover, early exit, freeze, resume, reset, keyboard, 320px and reduced motion", spread.count, "names, first outside at", Math.round(spread.outsideAt), "ms");
  } catch (e) {
    console.error("Clock check failed",lang,errors);
    throw e;
  } finally {
    await context.close();
  }
}
try {
  for (const lang of ["zh", "en"]) await exercise(lang);
} finally {
  await browser.close();
  server.close();
}
