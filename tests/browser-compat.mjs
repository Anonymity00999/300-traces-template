// Local-only regression tests. No platform account, remote player or database involved.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, webkit, firefox } from "playwright";
import { serve } from "./serve-build.mjs";

// Run after a static build, from the project root. The default uses installed Chrome.
// OS_ENGINES=chrome,webkit,firefox,legacy node tests/browser-compat.mjs dist
// Install Playwright WebKit and Firefox locally for the optional engines.
// Touch profiles simulate mobile input. They do not identify or certify a handset.
const target = process.argv[2] || "dist";

// A frozen WebKit on older host systems can require a matching official
// Playwright controller. Use one only when explicitly supplied.
const webkitDriver = process.env.OS_WEBKIT_CONTROLLER
  ? (
      await import(
        pathToFileURL(resolve(process.env.OS_WEBKIT_CONTROLLER)).href
      )
    ).webkit
  : webkit;
const profiles = {
  chrome: { engine: chromium, width: 393, height: 851 },
  webkit: { engine: webkitDriver, width: 390, height: 844 },
  firefox: { engine: firefox, width: 1280, height: 800, mouse: true },
  legacy: { engine: chromium, width: 320, height: 720, legacy: true },
};
const { server, origin } = await serve(target);
const selected = (process.env.OS_ENGINES || "chrome,legacy").split(",");
async function run(name) {
  assert.ok(Object.hasOwn(profiles, name), "Unknown profile: " + name);
  const {
    engine,
    width,
    height,
    mouse = false,
    legacy = false,
  } = profiles[name];
  const browser = await engine.launch({
    headless: true,
    ...(name === "webkit" && webkitDriver !== webkit
      ? { executablePath: webkit.executablePath() }
      : {}),
    ...(engine === chromium
      ? {
          channel: "chrome",
          args: ["--mute-audio", "--disable-background-networking"],
        }
      : {}),
  });
  const errors = [];
  let step = "load";
  try {
    const ctx = await browser.newContext({
      viewport: { width, height },
      ...(mouse ? {} : { isMobile: true, hasTouch: true }),
      reducedMotion: "no-preference",
      serviceWorkers: "block",
      locale: "zh-CN",
    });
    await ctx.route("**/*", (route) => {
      const req = route.request(),
        url = new URL(req.url()),
        path = url.pathname;
      if (url.origin !== origin) {
        // The iframe is replaced with a document, never a live platform connection.
        if (
          req.resourceType() === "document" &&
          /(^|\.)(bilibili\.com|vimeo\.com)$/.test(url.hostname)
        )
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Isolated film</title>",
          });
        return route.abort();
      }
      if (path === "/api/site-settings") return route.fulfill({ json: {} });
      if (path.startsWith("/api/"))
        return route.fulfill({
          json: {
            traces: [],
            events: [],
            items: [],
            ids: [],
            readingTime: {},
            found: false,
            guestbook: [],
          },
        });
      if (req.method() !== "GET") return route.abort();
      return route.continue();
    });
    const p = await ctx.newPage();
    p.on("pageerror", (err) => errors.push(String(err.message).slice(0, 165)));
    p.setDefaultTimeout(8500);
    await p.addInitScript((legacy) => {
      if (window.top !== window) return;
      localStorage.setItem("trace-archive-passport-seen-v1", "yes");
      if (legacy) {
        for (const k of ["ResizeObserver", "IntersectionObserver"])
          delete window[k];
        delete Object.hasOwn;
        delete AbortSignal.timeout;
        const native = window.matchMedia.bind(window);
        window.matchMedia = (query) => {
          const m = native(query);
          // Simulate a MediaQueryList with only the original listener API.
          return {
            get matches() {
              return m.matches;
            },
            media: m.media,
            addListener: m.addListener.bind(m),
            removeListener: m.removeListener.bind(m),
          };
        };
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...params) {
          return type.includes("webgl")
            ? null
            : get.call(this, type, ...params);
        };
      }
      const draw = CanvasRenderingContext2D.prototype.fillText;
      window.nameFrames = 0;
      CanvasRenderingContext2D.prototype.fillText = function (...params) {
        if (
          this.canvas.classList.contains("clock-names") &&
          this.globalAlpha > 0.035
        )
          window.nameFrames++;
        return draw.apply(this, params);
      };
    }, legacy);
    const one = (s) => p.locator(s).first();
    const press = async (loc) => (mouse ? loc.click() : loc.tap());
    const fits = async () => {
      const { vw, sw } = await p.evaluate(() => ({
        vw: innerWidth,
        sw: document.documentElement.scrollWidth,
      }));
      assert.ok(
        sw <= vw + 1 && vw <= width + 1,
        "overflow or unscaled page: " + [sw, vw, width],
      );
    };
    await p.goto(origin, { waitUntil: "domcontentloaded" });
    await one(".archive-shell.is-ready").waitFor();
    await one(".period-fragment-main").waitFor({ state: "attached" });
    await p.waitForFunction(
      () =>
        !document.querySelector(".startup-screen") &&
        document.querySelector(".river-name"),
    );
    assert.equal(await one(".archive-shell").getAttribute("lang"), "zh-CN");
    assert.equal(
      (await p.locator(".period-timeline [role=tab]").count()) ||
        (await p.locator("[role=tab]").count()),
      7,
    );
    await fits();
    step = "Bilibili open/close";
    const cover = one(".media-entrance .film-play-poster"),
      iframe = one(".media-entrance iframe");
    await press(cover);
    await iframe.waitFor();
    assert.match(await iframe.getAttribute("src"), /bilibili\.com/);
    await one(".media-entrance .film-loading").waitFor({ state: "detached" });
    await press(p.getByRole("button", { name: "收起影像", exact: true }));
    await iframe.waitFor({ state: "detached" });
    await cover.waitFor();
    await fits();
    step = "return scroll";
    await p.evaluate(() => window.scrollTo(0, innerHeight));
    await p.waitForFunction(() => scrollY > 80);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForFunction(() => scrollY < 2);
    step = "caption menu";
    const cc = one(".period-sound-layer .audio-caption-select");
    for (const mode of ["both", "en", "zh", "off"]) {
      await cc.selectOption(mode);
      assert.equal(await cc.inputValue(), mode);
    }
    await fits();
    step = "clock";
    const stage = one(".spatial-clock-stage"),
      contact = one(".spatial-clock-contact"),
      pause = one(".spatial-clock-pause"),
      reset = one(".spatial-clock-reset"),
      canvas = one("body > .clock-names");
    await stage.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await one(".spatial-glass[data-fountain=ready]").waitFor({
      state: "attached",
    });
    await p.waitForTimeout(280);
    if (mouse) {
      await contact.hover();
      await p.waitForTimeout(1800);
      assert.equal(await canvas.isVisible(), false, "hover started early");
    } else {
      const box = await contact.boundingBox();
      assert.ok(box, "clock face is unavailable");
      const touch = () =>
        p.touchscreen.tap(
          Math.round(box.x + box.width / 2),
          Math.round(box.y + box.height / 2),
        );
      await touch();
      await p.waitForTimeout(115);
      await touch();
      await p.waitForTimeout(115);
      assert.equal(
        await canvas.isVisible(),
        false,
        "two taps triggered animation",
      );
      await touch();
    }
    step = "name release";
    await p.waitForFunction(() => window.nameFrames > 0, undefined, {
      timeout: mouse ? 14500 : 2400,
    });
    await canvas.waitFor();
    await fits();
    step = "pause and resume";
    await press(pause);
    await p.waitForFunction(
      () =>
        document
          .querySelector(".spatial-clock-pause")
          .getAttribute("aria-pressed") === "true",
    );
    const frames = await p.evaluate(() => window.nameFrames);
    await p.waitForTimeout(320);
    assert.equal(
      await p.evaluate(() => window.nameFrames),
      frames,
      "pause did not freeze names",
    );
    await press(pause);
    await p.waitForFunction((n) => window.nameFrames > n, frames);
    step = "reset";
    await press(reset);
    await canvas.waitFor({ state: "hidden" });
    step = "local progress";
    const progress = await p.evaluate(() => {
      const key = localStorage.getItem("trace-archive-passport-v1");
      const stored = JSON.parse(
        localStorage.getItem("trace-archive-personal-v3:" + key),
      );
      return {
        pass: !!key,
        record: !!stored,
        includesFilm: JSON.stringify(stored).includes("film-main"),
      };
    });
    assert.deepEqual(progress, {
      pass: true,
      record: true,
      includesFilm: true,
    });
    await fits();
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      name,
      browser.version(),
      width + "px",
      "archive, isolated Bilibili open/close, scroll, captions menu, " +
        (mouse ? "mouse hover" : "three taps") +
        ", pause, resume, reset, local history",
    );
  } catch (error) {
    throw new Error([step, error.message, ...errors.slice(0, 4)].join("\n"));
  } finally {
    await browser.close();
  }
}
let failed = false;
try {
  for (const name of selected) {
    try {
      await run(name);
    } catch (e) {
      failed = true;
      console.error("FAIL", name, String(e.message).slice(0, 650));
    }
  }
} finally {
  server.close();
}
if (failed) process.exitCode = 1;
