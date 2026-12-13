import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL } from "../app/data/film-entrance.ts";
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
    await page.addInitScript((locale) => localStorage.setItem("trace-archive-locale-v1", locale), locale);
    await page.route("**/*", (r) =>
      new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
    );
    await page.route("**/api/**", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: '{"ids":[],"items":[]}' }),
    );
    await page.route("https://player.vimeo.com/**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "text/html",
        body: fs.readFileSync(new URL("./fixtures/vimeo-player.html", import.meta.url), "utf8"),
      }),
    );
    await page.goto(url.href, { waitUntil: "networkidle" });
    const poster = page.locator(".film-play-poster");
    await poster.waitFor();
    const choices = page.locator(".film-route-options");
    const source = page.locator(".film-source-link");
    if (MAIN_BILIBILI_URL) {
      // Check the language-specific default without opening any external page.
      const vimeo = choices.getByRole("button", { name: "Vimeo", exact: true });
      const bilibili = choices.getByRole("button", { name: locale === "zh" ? "哔哩哔哩" : "Bilibili", exact: true });
      assert.equal(await vimeo.getAttribute("aria-pressed"), String(locale === "en"));
      assert.equal(await bilibili.getAttribute("aria-pressed"), String(locale === "zh"));
      await page.locator(".language-switch").click();
      assert.equal(await choices.locator("button").first().getAttribute("aria-pressed"), String(locale === "zh"));
      await page.locator(".language-switch").click();
      if (locale === "en") await bilibili.click();
      assert.equal(await poster.getAttribute("href"), MAIN_BILIBILI_URL);
      assert.equal(await source.getAttribute("href"), MAIN_BILIBILI_URL);
      assert.equal(await source.getAttribute("target"), "_blank");
      assert.match(await source.ariaSnapshot(), locale === "zh" ? /穿梭至哔哩哔哩/ : /Watch on Bilibili/);
      assert.equal(await page.locator(".film-fullscreen-toggle").count(), 0);
      assert.equal(await poster.getAttribute("target"), "_blank");
      assert.equal(await page.locator(".media-frame iframe").count(), 0);
      // The described film, captions and transport below use the embedded Vimeo player.
      await vimeo.click();
      assert.equal(await vimeo.getAttribute("aria-pressed"), "true");
    } else {
      assert.equal(await choices.count(), 0);
    }
    assert.equal(await poster.evaluate(el => el.tagName), "BUTTON");
    assert.equal(await source.getAttribute("href"), MAIN_VIMEO_URL);
    assert.match(await source.ariaSnapshot(), locale === "zh" ? /穿梭至Vimeo/ : /Watch on Vimeo/);
    await page.locator(".accessibility-entry").click();
    await page
      .getByRole("checkbox", {
        name: locale === "zh" ? "开启无障碍模式" : "Enable accessibility mode",
        exact: true,
      })
      .check();
    await page.keyboard.press("Escape");
    await page.locator(".film-description-toggle").click();
    assert.equal(await page.locator(".media-frame iframe").count(), 0);
    await page.locator(".film-play-poster").click();
    await page.waitForFunction(() => !document.querySelector(".film-description-audio")?.paused);
    const frame = await page.locator(".media-frame iframe").getAttribute("src");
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
    await page.locator(".language-switch").click();
    await page.waitForFunction(
      (other) => document.querySelector(".film-description-audio")?.src.endsWith(`.${other}.mp3`),
      locale === "zh" ? "en" : "zh",
    );
    await page.waitForFunction(() => {
      const a = document.querySelector(".film-description-audio");
      return a && !a.paused && a.currentTime > 124;
    });
    assert.equal(
      await page.locator(".media-frame iframe").getAttribute("src"),
      frame,
      "A language change preserves the video and position",
    );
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
    await page.waitForFunction(() => !document.querySelector(".film-description-audio")?.paused);
    await page.locator(".accessibility-entry").click();
    await page
      .getByRole("checkbox", {
        name: locale === "zh" ? "Enable accessibility mode" : "开启无障碍模式",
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
    assert.deepEqual(errors, []);
    results.push({ locale, languageKeepsTime: true, singleAudibleProgramme: true, errors });
    await context.close();
  }
  console.log(JSON.stringify(results, null, 2));
  if (process.env.A11Y_REPORT)
    fs.writeFileSync(process.env.A11Y_REPORT, JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
