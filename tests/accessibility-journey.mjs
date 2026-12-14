import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL, VERIFIED_BILIBILI_PART } from "../app/data/film-entrance.ts";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
const url = new URL(process.env.A11Y_URL || "http://127.0.0.1:5195/");
assert.equal(url.hostname, "127.0.0.1");
const results = [];
try {
  for (const locale of ["zh", "en"]) {
    const context = await browser.newContext({
      viewport: { width: locale === "zh" ? 390 : 1440, height: 960 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // Leave the first context unseeded to exercise a genuine first visit.
    if (locale === "en") await page.addInitScript(() => localStorage.setItem("trace-archive-locale-v1", "en"));
    await page.route("**/*", (r) =>
      new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
    );
    await page.route("**/api/**", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: '{"ids":[],"items":[]}' }),
    );
    const loading = page.locator(".media-frame .film-loading[role=status]");
    async function checkLoading(message) {
      await loading.waitFor({ state: "visible", timeout: 4000 });
      assert.equal(await loading.textContent(), message);
      assert.equal(await loading.evaluate(el => getComputedStyle(el).pointerEvents), "none");
    }
    let vimeoRequests = 0;
    await page.route("https://player.vimeo.com/**", async (r) => {
      vimeoRequests++;
      await checkLoading("Loading… This may take a little longer the first time.");
      return r.fulfill({
        status: 200,
        contentType: "text/html",
        body: fs.readFileSync(new URL("./fixtures/vimeo-player.html", import.meta.url), "utf8"),
      });
    });
    const biliRequests = [];
    await page.route("https://player.bilibili.com/**", async (route) => {
      await checkLoading("加载中……首次加载速度可能偏慢。");
      biliRequests.push(new URL(route.request().url()));
      return route.fulfill({ contentType: "text/html", body: "<title>Embedded film</title><main>Film</main>" });
    });
    await page.goto(url.href, { waitUntil: "networkidle" });
    const poster = page.locator(".film-play-poster");
    const source = page.locator(".film-source-link");
    const player = page.locator(".media-frame iframe");
    const changeLanguage = page.locator(".language-switch");
    async function checkCover(language) {
      const zh = language === "zh";
      const target = zh ? MAIN_BILIBILI_URL : MAIN_VIMEO_URL;
      await page.locator(".header-tools").getByRole("button", { name: zh ? "EN" : "中文", exact: true }).waitFor();
      assert.equal(await player.count(), 0, "Changing language never launches another player");
      assert.equal(await loading.count(), 0);
      if (!target) {
        assert.equal(await source.count(), 0);
        assert.equal(await poster.count(), 0);
        return;
      }
      await poster.waitFor();
      assert.equal(await poster.evaluate(el => el.tagName), "BUTTON");
      assert.equal(await poster.getAttribute("href"), null);
      assert.equal(await source.getAttribute("href"), target);
      assert.equal(await source.getAttribute("target"), "_blank");
      assert.match(await source.ariaSnapshot(), zh ? /穿梭至哔哩哔哩/ : /Watch on Vimeo/);
      const entrance = page.locator(".media-entrance");
      assert.doesNotMatch(await poster.ariaSnapshot(), zh ? /Vimeo/i : /Bilibili|哔哩哔哩/i);
      assert.equal(await entrance.getByRole("button", {name: /^(Vimeo|哔哩哔哩|Bilibili)$/i}).count(), 0);
    }
    await checkCover(locale);
    if (MAIN_BILIBILI_URL && MAIN_VIMEO_URL) {
      const switcher = page.locator(".film-switch");
      await switcher.press("Enter");
      assert.equal(await source.getAttribute("href"), locale === "zh" ? MAIN_VIMEO_URL : MAIN_BILIBILI_URL);
      assert.equal(await switcher.innerText(), locale === "zh" ? "切换至哔哩哔哩" : "Switch to Vimeo");
      assert.equal(await player.count(), 0);
      await switcher.press("Space");
      await checkCover(locale);
    }
    if (locale === "en") {
      await changeLanguage.click();
      await checkCover("zh");
    }
    if (MAIN_BILIBILI_URL) {
      assert.equal(await page.locator(".film-fullscreen-toggle").count(), 0);
      assert.equal(biliRequests.length, 0, "Do not load Bilibili before the user presses play");
      const originalPage = page.url();
      const popups = [];
      page.on("popup", (popup) => popups.push(popup));
      if (locale === "zh") await poster.click();
      else await poster.press("Enter");
      await player.waitFor({ state: "visible" });
      await page.frameLocator(".media-frame iframe").locator("main").waitFor();
      await loading.waitFor({ state: "detached" });
      const film = new URL(MAIN_BILIBILI_URL);
      const embedded = biliRequests[0];
      assert.equal(embedded.pathname, "/player.html");
      assert.equal(embedded.searchParams.get("bvid"), film.pathname.split("/")[2]);
      const part = film.searchParams.get("p") ?? "1";
      if (VERIFIED_BILIBILI_PART.bvid === film.pathname.split("/")[2] && VERIFIED_BILIBILI_PART.part === Number(part)) {
        assert.equal(embedded.searchParams.get("cid"), VERIFIED_BILIBILI_PART.cid);
        assert.equal(embedded.searchParams.has("p"), false);
      } else {
        assert.equal(embedded.searchParams.has("cid"), false);
        assert.equal(embedded.searchParams.get("p"), part);
      }
      assert.equal(embedded.searchParams.get("autoplay"), "1");
      assert.equal(embedded.searchParams.get("danmaku"), "0");
      assert.ok(await player.evaluate((el) => el.allowFullscreen || el.allow.includes("fullscreen")));
      assert.equal(await source.getAttribute("href"), MAIN_BILIBILI_URL);
      assert.equal(page.url(), originalPage);
      assert.equal(popups.length, 0, "Play stays on the site");
      if (locale === "zh") {
        await page.locator(".film-reading-link").click();
        await player.waitFor({ state: "detached" });
        await page.waitForFunction(() => document.activeElement?.id === "encounter-heading");
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        assert.equal(await page.locator(".site-header").evaluate(el => el.getBoundingClientRect().top), 0);
      }
    }
    await changeLanguage.click();
    await checkCover("en");
    assert.equal(biliRequests.length, MAIN_BILIBILI_URL ? 1 : 0);
    assert.equal(vimeoRequests, 0, "Switching to English must not preload Vimeo");
    if (!MAIN_VIMEO_URL) {
      assert.deepEqual(errors, []);
      await context.close();
      continue;
    }
    await page.locator(".accessibility-entry").click();
    await page
      .getByRole("checkbox", {
        name: "Enable accessibility mode",
        exact: true,
      })
      .check();
    await page.keyboard.press("Escape");
    await page.locator(".film-description-toggle").click();
    assert.equal(await page.locator(".media-frame iframe").count(), 0);
    await page.locator(".film-play-poster").click();
    await page.waitForFunction(() => document.querySelector(".film-description-audio")?.paused === false);
    assert.equal(await loading.count(), 0);
    const frame = new URL(await player.getAttribute("src"));
    assert.equal(frame.origin, "https://player.vimeo.com");
    assert.equal(frame.pathname, "/video" + new URL(MAIN_VIMEO_URL).pathname.replace(/\/$/, ""));
    assert.equal(await source.getAttribute("href"), MAIN_VIMEO_URL);
    // Send the duplicate handshake after playback has begun. Wait for the
    // next clock request so any redundant pause has had time to reach the player.
    const fixture = page.frames().find((f) => f.url().startsWith("https://player.vimeo.com/"));
    const remainedPlaying = await fixture.evaluate(() => new Promise((resolve) => {
      const deadline = setTimeout(() => resolve(false), 3500);
      const check = (event) => {
        if (event.source !== parent || typeof event.data !== "string") return;
        if (JSON.parse(event.data).method !== "getCurrentTime") return;
        window.removeEventListener("message", check);
        clearTimeout(deadline);
        resolve(playing);
      };
      window.addEventListener("message", check);
      parent.postMessage(JSON.stringify({ method: "ping" }), "*");
    }));
    assert.equal(remainedPlaying, true, "A late player handshake must not interrupt playback");
    assert.equal(await page.locator(".film-description-audio").evaluate((a) => a.paused), false);
    const transport = page.locator(".film-transport");
    await transport.getByRole("slider").fill("125");
    await page.waitForFunction(
      () => Math.abs(document.querySelector(".film-description-audio").currentTime - 125) < 2,
    );
    const oldAudio = await page.locator(".film-description-audio").elementHandle();
    await changeLanguage.click();
    await checkCover("zh");
    assert.ok(await oldAudio.evaluate(a => a.paused), "Switching platforms stops audio description");
    assert.equal(await page.locator(".film-transport,.film-captions").count(), 0);
    assert.equal(await page.locator("html").getAttribute("data-reading-enabled"), "on");
    const transcript = page.locator(".media-entrance .media-text-alternative");
    await transcript.locator("summary").click();
    await transcript.locator('.transcript-body[lang="zh"]').waitFor();
    assert.match(await transcript.locator("audio").getAttribute("src"), /\.zh\.mp3$/);
    await transcript.locator("summary").click();
    await changeLanguage.click();
    await checkCover("en");
    assert.equal(biliRequests.length, MAIN_BILIBILI_URL ? 1 : 0);
    assert.equal(vimeoRequests, 1, "Only Play may start a new film request");
    await page.locator(".film-description-toggle").click();
    await poster.click();
    await page.waitForFunction(() => document.querySelector(".film-description-audio")?.paused === false);
    await transport.getByRole("slider").fill("75");
    await page.waitForFunction(
      () => Math.abs(document.querySelector(".film-description-audio").currentTime - 75) < 2,
    );
    const text = page.locator(".media-entrance .media-text-alternative");
    // Seek and language changes can resize the caption strip. Focus the transcript
    // before scrolling so the pointer cannot land inside the moving video frame.
    const summary = text.locator("summary");
    await summary.evaluate((el) => el.scrollIntoView({ block:"center", behavior:"instant" }));
    await summary.click();
    await text.locator(".transcript-body").waitFor();
    const standalone = text.locator("audio");
    await standalone.evaluate((a) => a.play());
    await page.waitForFunction(() => document.querySelector(".film-description-audio").paused);
    assert.equal(await standalone.evaluate((a) => a.paused), false);
    await page.getByRole("tab").first().click();
    const programme = page
      .locator(".period-sound-card")
      .filter({ has: page.locator("#media-text-hpr4596-2026-03-16") });
    await programme.locator(".period-sound-play").click();
    await page.waitForFunction(() => {
      const a = document.querySelector(".period-sound-continuity audio");
      return a && !a.paused;
    });
    assert.equal(
      await standalone.evaluate((a) => a.paused),
      true,
      "A programme stops independent film audio",
    );
    await transport.getByRole("button").first().click();
    await page.waitForFunction(() => document.querySelector(".period-sound-continuity audio")?.paused);
    await page.waitForFunction(() => document.querySelector(".film-description-audio")?.paused === false);
    await page.locator(".accessibility-entry").click();
    await page
      .getByRole("checkbox", {
        name: "Enable accessibility mode",
        exact: true,
      })
      .uncheck();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector(".film-description-audio")?.paused);
    assert.equal(
      await page.locator(".film-description-toggle,.media-text-alternative,.film-captions").count(),
      0,
      "Leaving accessibility mode removes auxiliaries and pauses the described track",
    );
    const fullscreen = page.locator(".film-fullscreen-toggle");
    await fullscreen.click();
    await page.locator(".film-viewport[aria-modal=true]").waitFor();
    const currentFrame = page.frames().find(f => f.url().startsWith("https://player.vimeo.com/"));
    await currentFrame.evaluate(() => { play(); });
    await page.waitForFunction(() => document.documentElement.classList.contains("is-cinema"));
    await currentFrame.evaluate(() => { pause(); });
    await page.waitForFunction(() => !document.documentElement.classList.contains("is-cinema"));
    assert.equal(await page.locator(".film-viewport[aria-modal=true]").count(), 1, "Pause keeps the viewer open");
    await currentFrame.evaluate(() => send({ event: "ended" }));
    await page.waitForFunction(() => document.activeElement === document.querySelector(".film-fullscreen-toggle"));
    assert.equal(await page.evaluate(() => document.body.style.overflow), "");
    assert.equal(await page.locator(".site-header").evaluate(el => el.closest("[inert]") === null), true);
    assert.deepEqual(errors, []);
    results.push({ locale, languageResetsFilm: true, singleAudibleProgramme: true, errors });
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (process.env.A11Y_REPORT)
    fs.writeFileSync(process.env.A11Y_REPORT, JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
