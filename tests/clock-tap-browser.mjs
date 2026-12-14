import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

// Run from the project root with node tests/clock-tap-browser.mjs dist.
// Stub all network activity apart from the local static build. Exercise the
// SVG fallback here; clock-fountain-browser.mjs covers the WebGL renderer.
const target = process.argv[2] || "dist";
const traces = [0, 1, 2].flatMap((i) =>
  JSON.parse(readFileSync(target + "/archive-data/trace-data-" + i + ".json", "utf8")),
);
const names = traces
  .map((t) => t.author?.trim().normalize())
  .filter((x) => x && !/^(undefined|null)$/i.test(x));
const labels = [...new Set(names)].sort();
assert.ok(labels.length > 1, "roster required for the two-round test");
const { server, origin } = await serve(target);
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
async function check(locale, width) {
  const mobile = width < 620;
  const ctx = await browser.newContext({
    viewport: { width, height: 850 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
    reducedMotion: "no-preference",
    serviceWorkers: "block",
  });
  try {
    const p = await ctx.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message.slice(0, 110)));
    p.setDefaultTimeout(13000);
    await ctx.route("**/*", (route) => {
      const r = route.request(),
        url = new URL(r.url()),
        path = url.pathname;
      if (url.origin !== origin) return route.abort();
      if (path === "/api/site-settings") return route.fulfill({ json: {} });
      if (path.startsWith("/api/"))
        return route.fulfill({
          json: { ids: [], traces: [], items: [], events: [], guestbook: [], readingTime: {}, found: false },
        });
      if (r.method() !== "GET") return route.abort();
      return route.continue();
    });
    await p.addInitScript((locale) => {
      localStorage.setItem("trace-archive-locale-v1", locale);
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...args) {
        return k === "webgl" && this.classList.contains("spatial-canvas") ? null : get.call(this, k, ...args);
      };
      // Only advance the renderer between inputs: gestures must be timed by
      // the browser's own PointerEvents, including clock echo cooldowns.
      const native = requestAnimationFrame.bind(window),
        cancel = cancelAnimationFrame.bind(window);
      let ticking = false,
        sequence = -100,
        queue = new Map(),
        clock = 0,
        time = 0,
        draws = 0,
        frames = 0;
      const launches = new Map();
      window.requestAnimationFrame = (cb) => {
        if (!ticking) return native(cb);
        const id = sequence--;
        queue.set(id, cb);
        return id;
      };
      window.cancelAnimationFrame = (id) => (id < 0 ? queue.delete(id) : cancel(id));
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (ticking && this.canvas.classList.contains("clock-names")) frames++;
        return clear.apply(this, args);
      };
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (name, ...args) {
        if (ticking && this.canvas.classList.contains("clock-names")) {
          const rows = launches.get(name) || [];
          // A single flight never exceeds six seconds. It can pass outside
          // the viewport and re-enter on the same curved orbit.
          if (!rows.length || time - rows.at(-1).start > 6000) rows.push({ name, start: time, visible: 0 });
          const { e, f } = this.getTransform();
          if (e > 0 && e < this.canvas.width && f > 0 && f < this.canvas.height && this.globalAlpha > 0.25)
            rows.at(-1).visible++;
          launches.set(name, rows);
          draws++;
        }
        return fill.call(this, name, ...args);
      };
      window.stepper = () =>
        new Promise((done) => {
          ticking = true;
          native(() =>
            native((t) => {
              clock = t;
              done();
            }),
          );
        });
      window.advance = (count) => {
        const c = document.querySelector("canvas.clock-names"),
          stage = document.querySelector(".spatial-clock-stage");
        for (let n = 0; n < count; n++) {
          clock += 95;
          if (stage.dataset.clockPaused !== "true") time += 95;
          const work = [...queue.values()];
          queue.clear();
          for (const cb of work) cb(clock);
        }
        return {
          hidden: c.hidden,
          width: c.width,
          height: c.height,
          frames,
          draws,
          paused: stage.dataset.clockPaused === "true",
        };
      };
      window.launched = () => [...launches.values()].flat().sort((a, b) => a.start - b.start);
    }, locale);
    await p.goto(origin);
    const stage = p.locator(".spatial-clock-stage"),
      contact = p.locator(".spatial-clock-contact");
    const pause = p.locator(".spatial-clock-pause"),
      reset = p.locator(".spatial-clock-reset");
    await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await stage.locator("[data-fountain=ready]").waitFor();
    await p.waitForFunction(
      () => !document.querySelector(".startup-screen") && document.querySelector(".river-name"),
    );
    await p.waitForTimeout(380);
    const roster = await p.locator(".river-name-set").first().locator(".river-name").allTextContents();
    assert.ok(
      JSON.stringify(roster.map((n) => n.trim().normalize()).sort()) === JSON.stringify(labels),
      "DOM differs from the published author roster",
    );
    const tick = (n) => p.evaluate((n) => advance(n), n);
    const centre = async (control) => {
      const box = await control.boundingBox();
      assert.ok(box, "control not rendered");
      const x = Math.round(box.x + box.width / 2),
        y = Math.round(box.y + box.height / 2);
      assert.ok(
        await control.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [x, y]),
        "clock control is obstructed or offscreen",
      );
      return [x, y];
    };
    const tap = async (control) => p.touchscreen.tap(...(await centre(control)));
    const mark = async () => {
      await tap(contact);
      await tick(1);
    };
    const pair = async () => {
      await mark();
      await p.waitForTimeout(110);
      await mark();
    };
    const triple = async () => {
      await pair();
      assert.equal((await tick(1)).hidden, true, "two taps activated the fountain");
      await p.waitForTimeout(110);
      await tap(contact);
      const started = await tick(5);
      assert.ok(
        !started.hidden && started.width > 0 && started.height > 0,
        "three taps did not launch within 475 ms",
      );
    };
    if (mobile) {
      // An actual downward page scroll that begins on the clock must not
      // consume the series or provide the last tap after two valid ones.
      const cdp = await ctx.newCDPSession(p);
      try {
        const [x, y] = await centre(contact);
        const before = await p.evaluate(() => {
          window.clockCancelled = false;
          document
            .querySelector(".spatial-clock-contact")
            .addEventListener("pointercancel", () => (window.clockCancelled = true), { once: true });
          return scrollY;
        });
        await tap(contact);
        await p.waitForTimeout(110);
        await tap(contact);
        await p.waitForTimeout(110);
        const finger = (type, offset) =>
          cdp.send("Input.dispatchTouchEvent", {
            type,
            touchPoints: type === "touchEnd" ? [] : [{ x, y: y - offset, id: 1 }],
          });
        await finger("touchStart", 0);
        for (const dy of [8, 23, 40, 56, 66]) {
          await finger("touchMove", dy);
          await p.waitForTimeout(24);
        }
        await p.waitForTimeout(88);
        await finger("touchEnd", 0);
        await p.waitForFunction((top) => window.clockCancelled && scrollY > top + 12, before, {
          timeout: 3200,
          polling: 40,
        });
        await tap(contact);
        await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await p.waitForTimeout(220);
      } finally {
        await cdp.detach();
      }
    }
    await p.evaluate(() => window.stepper());
    if (mobile) {
      const quiet = async (msg) => {
        const frame = await tick(45);
        assert.ok(frame.hidden && !frame.draws && !frame.frames, msg);
      };
      await quiet("scrolling or re-entry started the fountain");
      await tap(reset);
      await mark();
      await quiet("single tap activated after dwell");
      await p.waitForTimeout(740);
      await pair();
      await quiet("double tap activated after dwell");
      await p.waitForTimeout(740);
      await mark();
      await quiet("slow third tap incorrectly completed the sequence");
      await tap(reset);
      await pair();
      await tap(reset);
      await mark();
      await quiet("reset did not discard partly-finished taps");
      await tap(reset);
      await triple();
      assert.ok((await tick(0)).draws > 0, "no lettering in first 475 ms");
      await tick(26);
    } else {
      await contact.hover();
      assert.equal((await tick(29)).hidden, true, "unexpected early mouse release");
      assert.equal((await tick(7)).hidden, false, "no release after a three-second hover");
      await tick(27);
    }
    const hold = async () => {
      if (mobile) await tap(pause);
      else await pause.press("Enter");
      const frozen = await tick(2);
      assert.ok(frozen.paused && !frozen.hidden);
      assert.deepEqual(await tick(28), frozen, "drawing continued while paused");
      if (mobile) await tap(pause);
      else await pause.press("Space");
      const moving = await tick(5);
      assert.ok(!moving.paused && moving.draws > frozen.draws, "resume failed");
    };
    await hold();
    // Sample each lap about three seconds into the flight. Adapt to
    // changed contributor counts without hardcoding the number of names.
    const lap = Math.max(6, labels.length * (mobile ? 0.164 : 0.108) + 0.9);
    await tick(Math.round(lap / 0.095) - 5);
    await hold();
    const end = await tick(Math.ceil((lap + 8) / 0.095));
    assert.ok(end.hidden && !end.width && !end.height, "second round must release the canvas automatically");
    if (!mobile) {
      const box = await contact.boundingBox();
      await p.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
    }
    assert.deepEqual(await tick(48), end, "automatic third round");
    const events = await p.evaluate(() => window.launched());
    assert.equal(events.length, 2 * labels.length, "must draw exactly two rounds");
    for (let lap = 0; lap < 2; lap++) {
      const entries = events.slice(lap * labels.length, (lap + 1) * labels.length);
      const inLap = entries.map((x) => x.name).sort();
      assert.ok(JSON.stringify(inLap) === JSON.stringify(labels), "incomplete lap " + (lap + 1));
      assert.ok(
        entries.every((x) => x.visible > 0),
        "not all names entered the viewport in lap " + (lap + 1),
      );
    }
    if (!mobile) {
      await p.mouse.move(2, 2);
      await contact.hover();
    } else {
      // Rotate past the CSS desktop breakpoint without changing device input.
      // Settle layout before issuing a fresh touch, independently of fake draws.
      await p.setViewportSize({ width: 850, height: 390 });
      await stage.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await p.waitForTimeout(260);
      await tick(7);
      assert.ok(
        await p.evaluate(() => matchMedia("(pointer:coarse)").matches),
        "test environment no longer advertises its touch primary pointer",
      );
      await mark();
      const once = await tick(45);
      assert.equal(once.hidden, true, "a lone tap after a complete run triggered a third lap");
      await p.waitForTimeout(740);
      await triple();
    }
    assert.equal((await tick(52)).hidden, false, "deliberate replay failed");
    if (mobile) {
      await tap(pause);
      await tap(reset);
    } else await p.keyboard.press("Escape");
    const resetState = await tick(48);
    assert.ok(!resetState.paused && resetState.hidden && !resetState.width);
    if (mobile) {
      // Playwright's mouse emits genuine mouse PointerEvents while the
      // emulated device still advertises a coarse, touch-first pointer.
      await p.mouse.move(2, 2);
      await p.mouse.move(...(await centre(contact)));
      assert.equal((await tick(29)).hidden, true, "hybrid mouse activated before 3s");
      assert.equal((await tick(8)).hidden, false, "hybrid mouse failed to hover");
      await p.mouse.move(2, 2);
      await p.keyboard.press("Escape");
      assert.equal((await tick(46)).hidden, true, "hybrid reset failed");
      await pair();
      assert.equal((await tick(46)).hidden, true, "mouse hover counted as touch");
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      locale,
      "two rounds",
      width + "px",
      labels.length,
      "valid names per lap,",
      events.length,
      "visible launches, pause in both laps, natural finish, release, replay and reset",
      mobile
        ? "(three taps, scroll, gaps, singles, doubles, rotation and hybrid mouse verified)"
        : "(three-second hover verified)",
    );
  } finally {
    await ctx.close();
  }
}
try {
  await check("zh", 1080);
  await check("en", 390);
} finally {
  await browser.close();
  server.close();
}
