import { appearance, checkAppearance } from "./visual-contract.mjs";
// Run from a clean build: node tests/view-browser.mjs [dist] [optional comparison dist]
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { FILM_POST_URL, publicFilmPost } from "../app/data/film-post.ts";
import { serve } from "./serve-build.mjs";
import { defaultPageCopy } from "../app/page-copy.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { audioDuration } from "../app/media.ts";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL } from "../app/data/film-entrance.ts";
const [target = "dist", reference] = process.argv.slice(2);
const widths = (process.env.VIEW_WIDTHS || "320,390,768,1440").split(",").map(Number);
async function isolate(context, origin, locale) {
  await context.addInitScript((lang) => {
    localStorage.setItem("trace-archive-locale-v1", lang);
    localStorage.setItem("trace-archive-passport-v1", "offline-view-check-pass");
    Math.random = () => 0.3729;
    Object.defineProperty(window, "Translator", {
      value: undefined,
      configurable: true,
    });
  }, locale);
  await context.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort("blockedbyclient");
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (req.method() === "POST" && url.pathname === "/api/contributions") {
      const { id } = req.postDataJSON();
      return route.fulfill({
        status: 201,
        json: { id, accepted: true, createdAt: "2026-03-20T10:00:00Z" },
      });
    }
    if (req.method() === "POST" && url.pathname === "/api/guestbook")
      return route.fulfill({ status: 201, json: { ok: true, id: req.headers()["x-archive-submission-id"], createdAt: "2026-03-20T10:00:00Z" } });
    const mocks = {
      "/api/progress": { found: true, ids: [], readingTime: {} },
      "/api/contributions": { items: [] },
      "/api/community": { traces: [], guestbook: [], events: [], media: [] },
      "/api/site-settings": { zh: { intro: "过期简介", progressScope: "", riverTitle: "旧河流副标" }, en: { intro: "Stale intro", progressScope: "Stale notice", riverTitle: "Old river label" } },
    };
    return route.fulfill({ json: mocks[url.pathname] || {} });
  });
}

async function checkFilmCover(page, zh, checkCurrent) {
  const name = zh ? "为三月的第三个星期作见证" : "Bearing witness to the third week of March";
  const cover = page.getByRole("region", { name, exact: true });
  const title = cover.getByRole("heading", { level: 1, name, exact: true });
  assert.equal(await page.locator("h1").count(), 1);
  assert.equal(await title.count(), 1, "The film and its heading retain the full accessible name");
  assert.equal(await title.getAttribute("id"), "media-entrance-heading");
  assert.equal(await cover.getAttribute("aria-labelledby"), "media-entrance-heading");
  assert.equal(await cover.getAttribute("data-cover"), "true");
  // A clipped 1px heading can still be "visible" to Playwright. Check its actual
  // layout and clipping, separately from its presence in the accessibility tree.
  const hidden = await title.evaluate((heading) => {
    const css = getComputedStyle(heading);
    const box = heading.getBoundingClientRect();
    return heading.classList.contains("sr-only") && css.position === "absolute" &&
      css.overflow === "hidden" && css.clipPath === "inset(50%)" && box.width <= 1 && box.height <= 1;
  });
  assert.ok(hidden, "The film title must be clipped and out of the page flow");
  const play = cover.locator("button.film-play-poster, a.film-play-poster[href]");
  const expected = zh ? MAIN_BILIBILI_URL : MAIN_VIMEO_URL;
  if (checkCurrent && !expected) {
    assert.equal(await cover.locator(".film-play-poster, .film-source-link, iframe").count(), 0);
    return;
  }
  assert.ok(await play.isVisible());
  assert.ok(await play.isEnabled());
  assert.match(await play.ariaSnapshot(), zh ? /播放影像/ : /Play film/);
  if (checkCurrent) {
    const source = cover.locator(".film-source-link");
    assert.ok(await source.isVisible());
    assert.equal(await source.getAttribute("target"), "_blank");
    assert.match(await source.getAttribute("rel"), /noopener/);
    assert.equal(await play.evaluate((el) => el.tagName), "BUTTON");
    assert.equal(await play.getAttribute("href"), null);
    assert.equal(await cover.locator("iframe").count(), 0);
    assert.equal(await source.getAttribute("href"), expected);
    assert.match(await source.innerText(), zh ? /穿梭至哔哩哔哩/ : /Vimeo/);
    assert.match(await source.ariaSnapshot(), zh ? /穿梭至哔哩哔哩/ : /Watch on Vimeo/);
    const switcher = cover.locator(".film-switch");
    if (MAIN_BILIBILI_URL && MAIN_VIMEO_URL) {
      assert.equal(await switcher.innerText(), zh ? "切换至 Vimeo" : "Switch to Bilibili");
      assert.ok(await switcher.isVisible());
    } else assert.equal(await switcher.count(), 0);
    assert.equal(await cover.getByRole("button", { name: /^(Vimeo|哔哩哔哩|Bilibili)$/i }).count(), 0);
    assert.ok((await source.boundingBox()).width > 20, "Keep the platform visible on phones");
  }
  const layout = await cover.evaluate((section) => {
    const frame = section.querySelector(".film-viewport");
    const css = getComputedStyle(section);
    const bounds = section.getBoundingClientRect();
    const rows = [...section.children].filter((child) => {
      const style = getComputedStyle(child);
      return !["absolute", "fixed"].includes(style.position) && child.getBoundingClientRect().height > 0;
    });
    return {
      image: css.backgroundImage,
      onlyPlayer: rows.length === 1 && rows[0] === frame,
      bottomGap: bounds.bottom - frame.getBoundingClientRect().bottom - parseFloat(css.paddingBottom),
    };
  });
  if (checkCurrent) {
    const narrow = page.viewportSize().width <= 580;
    const crop = await cover.locator(".ocean-cover img").evaluate(async frame => {
      await frame.decode();
      const css = getComputedStyle(frame);
      const loaded = performance.getEntriesByType("resource")
        .filter(r => r.name.includes("/media/") && r.name.includes("ocean-walk-"));
      return {
        url: new URL(frame.currentSrc).pathname,
        width: frame.naturalWidth,
        height: frame.naturalHeight,
        fit: css.objectFit,
        x: css.objectPosition.split(" ")[0],
        downloads: loaded.map(r => new URL(r.name).pathname),
      };
    });
    assert.ok(crop.url.includes(narrow ? "ocean-walk-mobile" : "ocean-walk-4k"));
    assert.equal(crop.fit, "cover");
    assert.equal(narrow ? parseFloat(crop.x) : crop.x, narrow ? 0 : "3%");
    assert.ok(Math.abs(crop.width / crop.height - (narrow ? 26 / 27 : 16 / 9)) < .01);
    assert.deepEqual(crop.downloads, [crop.url], "Preload must match this screen's only cover request");
  }
  assert.ok(layout.onlyPlayer, "The title must not leave an empty row on the sea");
  assert.ok(Math.abs(layout.bottomGap) <= 1, "Playback controls stay at the bottom of the cover");
  const skip = page.getByRole("link", { name: zh ? "跳至主片" : "Skip to film", exact: true });
  assert.equal(await skip.getAttribute("href"), "#media-entrance-heading");
  await skip.press("Enter");
  await page.waitForFunction(() => document.activeElement?.id === "media-entrance-heading");
}

// Sample the final composite, including the paper showing through the glass.
// Reduced motion keeps the pose fixed. Patch medians ignore the thin hands.
async function checkGlass(page) {
  const stage = page.locator(".spatial-clock-stage");
  await stage.scrollIntoViewIfNeeded();
  const png = await stage.screenshot();
  const [paper, sky, water] = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = document.createElement("canvas");
    const w = canvas.width = image.width, h = canvas.height = image.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    function median(x, y) {
      const rgba = ctx.getImageData((x - .05) * w, (y - .035) * h, .1 * w, .07 * h).data;
      const values = [];
      for (let i = 0; i < rgba.length; i += 4)
        values.push(.2126 * rgba[i] + .7152 * rgba[i + 1] + .0722 * rgba[i + 2]);
      return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    }
    return [median(.1, .35), median(.5, .35), median(.5, .65)];
  }, png.toString("base64"));
  assert.ok(paper - sky > 20 && sky - water > 12 && water > 110,
    `Clock lost tonal separation (paper ${paper}, sky ${sky}, water ${water})`);
}

async function inspect(browser, origin, width, locale, checkCurrent = true) {
  const mobile = width < 500;
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 568 : 900 },
    hasTouch: mobile,
    isMobile: mobile,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  try {
    await isolate(context, origin, locale);
    const page = await context.newPage();
    const issues = [];
    page.on("pageerror", (err) => issues.push(err.message));
    page.on("response", (r) => {
      if (r.status() >= 400) issues.push(r.status() + " " + new URL(r.url()).pathname);
    });
    page.setDefaultTimeout(7000);
    const snapshots = {},
      boxes = {};
    async function capture(name, selector) {
      const region = page.locator(selector);
      await region.waitFor({
        state: selector === ".archive-footer" ? "attached" : "visible",
      });
      const details = await region.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          text: element.innerText.replace(/\s+/g, " ").trim(),
          bounds: [rect.left, rect.top + scrollY, rect.width, rect.height],
          overflow: Math.max(
            document.documentElement.scrollWidth - innerWidth,
            element.getAttribute("role") === "dialog" ? element.scrollWidth - element.clientWidth : 0,
          ),
        };
      });
      assert.ok(details.overflow <= 1, `${width} ${locale} ${name}: overflow ${details.overflow}px`);
      snapshots[name] = details.text;
      boxes[name] = details.bounds;
    }
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.locator(".period-image-primary img").waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (checkCurrent && !process.env.VIEW_WIDTHS) checkAppearance(await appearance(page),width,locale);
    const zh = locale === "zh";
    if (zh && checkCurrent) await checkGlass(page);
    const header = page.locator(".header-tools");
    const names = zh
      ? ["EN", "回执码", "指令", "投稿", "现场二维码", "反馈", "无障碍设置"]
      : [
          "中文",
          "Receipt code",
          "Instruction",
          "Contribute",
          "QR code",
          "Feedback",
          "Accessibility settings",
        ];
    const menu = header.locator(".reader-tools");
    const toggle = menu.locator("summary");
    const panel = menu.locator(".reader-tools-panel");
    assert.ok(await toggle.isVisible());
    assert.equal(await panel.isVisible(), false);
    for (const i of [0, 6]) {
      assert.ok(await header.getByRole("button", { name: names[i], exact: true }).isVisible());
    }
    await toggle.press("Enter");
    await panel.waitFor();
    assert.equal(await panel.getByRole("button").count(), 5);
    for (let i = 1; i <= 5; i++) {
      const button = panel.getByRole("button", { name: names[i], exact: true });
      assert.ok(await button.isVisible());
      assert.equal(
        await button.evaluate((e, n) => e === e.parentElement.querySelectorAll("button")[n], i - 1),
        true,
      );
    }
    await capture("tools", ".reader-tools-panel");
    await panel.locator("button").first().press("Escape");
    assert.ok(await toggle.evaluate((e) => e === document.activeElement && !e.parentElement.open));
    await checkFilmCover(page, zh, checkCurrent);
    const jump = page.locator(".film-reading-link");
    assert.ok(await jump.isVisible());
    await jump.press("Enter");
    await page.waitForFunction(() => document.activeElement?.id === "encounter-heading");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    if (checkCurrent) {
      assert.deepEqual(
        await page.evaluate(() => [
          window.scrollY,
          document.querySelector(".archive-shell").scrollTop,
          document.querySelector(".site-header").getBoundingClientRect().top,
        ]),
        [0, 0, 0],
        "Returning to the top after an anchor jump must reveal the whole header",
      );
    }
    for (const selector of [".site-header", ".intro-block", ".encounter-section"])
      await capture(selector, selector);
    snapshots.headerNames = await header.ariaSnapshot();
    snapshots.reading = await page.locator(".encounter-section").ariaSnapshot();
    assert.equal(await page.locator(".trace-card").getByRole("button").count(), 0, "No extra read toggle");
    async function checkFooter(language) {
      const passage = page.locator("figure.love-passage");
      const section = page.locator(".country-acknowledgement");
      if (checkCurrent) {
        const footer = page.locator(".archive-footer");
        assert.equal(await page.locator(".media-credits, .archive-footer details").count(), 0);
        if (await footer.count()) {
          assert.ok((await footer.innerText()).trim(), "Do not render empty footers");
          assert.doesNotMatch(await footer.innerText(), /署名|Credits/i);
        }
      }
      const reference = page.locator('a[href="https://www.indigenous.gov.au/acknowledgement-country"]');
      if (language === "zh") {
        assert.equal(await section.count(), 0);
        assert.equal(await page.locator(".country-flag-pair, .country-flag-mark").count(), 0);
        assert.equal(await reference.count(), 0);
        assert.doesNotMatch(await page.locator("main").innerText(), /Gadigal Country|原住民土地致意/);
        if (!checkCurrent) return;
        assert.equal(await passage.count(), 1);
        assert.equal(await page.locator("#scratch-films + figure.love-passage").count(), 1);
        const quote = passage.locator("blockquote");
        assert.ok(await quote.isVisible());
        const ending = quote.locator(".love-closing");
        assert.equal(
          await ending.evaluate(el => getComputedStyle(el).fontSize),
          await quote.locator("p").first().evaluate(el => getComputedStyle(el).fontSize),
          `Closing line matches the passage at ${width}px`,
        );
        assert.equal(
          (await quote.textContent()).replace(/\s/g, ""),
          "爱是恒久忍耐，又有恩慈；爱是不嫉妒；爱是不自夸，不张狂，不做害羞的事，不求自己的益处，不轻易发怒，不计算人的恶，不喜欢不义，只喜欢真理；凡事包容，凡事相信，凡事盼望，凡事忍耐。爱是永不止息。",
        );
        assert.doesNotMatch(await page.locator("main").innerText(), /哥林多前书|13[:：]4–8/);
        assert.ok(await quote.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1),
          `Chinese passage fits at ${width}px`);
        return;
      }
      assert.equal(await passage.count(), 0);
      assert.doesNotMatch(await page.locator("main").innerText(), /爱是恒久忍耐|爱是永不止息/);
      assert.equal(
        await page.locator("#scratch-films + .country-acknowledgement").count(),
        1,
      );
      assert.equal(await section.getByRole("heading").innerText(), "Acknowledgement of Country");
      assert.equal(await section.locator("p:not(.eyebrow)").innerText(), defaultPageCopy("en").countryText);
      assert.equal(await section.getByRole("img").count(), 2);
      assert.ok(await reference.isVisible());
    }
    async function checkIntro(language) {
      if (checkCurrent) {
        const river = page.locator(".trace-river");
        assert.equal(await river.locator(".eyebrow").count(), 0);
        assert.equal(await river.locator("#trace-river-heading").textContent(), defaultPageCopy(language).riverHeading);
        assert.equal(await river.locator(".river-pause").count(), 1);
        assert.doesNotMatch(await river.innerText(), /旧河流副标|Old river label/);
      }
      if (checkCurrent) {
        const notice = page.locator(".progress-section .progress-meta + .progress-scope");
        assert.equal(await notice.innerText(), defaultPageCopy(language).progressScope);
        assert.ok(await notice.isVisible());
        assert.ok(await notice.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
      }
      const intro = page.locator(".archive-title-field .intro-copy");
      assert.equal(await intro.innerText(), defaultPageCopy(language).intro);
      assert.ok(await intro.evaluate(p => p.scrollWidth <= p.clientWidth + 1 && p.scrollHeight <= p.clientHeight + 1));
    }
    await checkIntro(locale);
    await checkFooter(locale);
    if (!zh) await capture(".country-acknowledgement", ".country-acknowledgement");
    const first = await page.locator(".trace-card .open-button").getAttribute("href");
    assert.match(first, /^https:\/\//);
    await page.locator(".encounter-section > .draw-button").click();
    assert.notEqual(await page.locator(".trace-card .open-button").getAttribute("href"), first);
    await capture("nextTrace", ".trace-card");
    // Exercise the real click handler without navigating to the linked article.
    const progress = page.getByRole("progressbar");
    const count = Number(await progress.getAttribute("aria-valuenow"));
    const article = page.locator(".trace-card .open-button");
    snapshots.currentUrl = await article.getAttribute("href");
    await article.evaluate((link) => link.addEventListener("click", (event) => event.preventDefault()));
    await article.press("Enter");
    await page.waitForFunction(
      (next) => Number(document.querySelector('[role="progressbar"]').getAttribute("aria-valuenow")) === next,
      count + 1,
    );
    await article.press("Enter");
    assert.equal(Number(await progress.getAttribute("aria-valuenow")), count + 1);
    assert.equal(await page.getByRole("tab").count(), 7);
    const audio = PERIOD_AUDIO.filter(entry => entry.status === "approved");
    let soundCount = 0;
    for (let day = 16; day <= 22; day++) {
      const id = "date-tab-2026-03-" + day;
      await page.locator("#" + id).click();
      await page.waitForFunction(
        (tab) =>
          document.querySelector("#period-content")?.getAttribute("aria-labelledby") === tab &&
          document.querySelectorAll(".period-fragment-main").length === 3 &&
          document.querySelector(".period-image-primary img")?.naturalWidth > 0,
        id,
      );
      assert.equal(await page.locator("#" + id).getAttribute("aria-selected"), "true");
      await capture("day" + day, "#period-content");
      await capture("audio" + day, "#sound-section");
      snapshots["links" + day] = await page
        .locator("#period-content a, #sound-section a")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      const cards = await page.locator(".period-sound-card").evaluateAll(items =>
        items.map(item => ({
          id: item.dataset.audioId,
          duration: item.querySelector(".period-fragment-meta")?.textContent,
          link: item.querySelector(".period-sound-actions a")?.getAttribute("href"),
        })),
      );
      for (const card of cards) {
        const recording = audio.find(entry => entry.id === card.id);
        assert.ok(recording);
        assert.equal(card.duration, audioDuration(recording.duration, locale) || undefined);
        assert.equal(card.link, recording.sourceUrl);
      }
      assert.equal(await page.locator("#sound-section .media-credits, #sound-section .transcript-provenance").count(), 0);
      soundCount += cards.length;
    }
    assert.equal(soundCount, 37);
    const dialog = page.getByRole("dialog");
    for (const i of [1, 2, 3, 4, 5, 6]) {
      if (i !== 6 && !(await panel.isVisible())) await toggle.press("Enter");
      const trigger = header.getByRole("button", {
        name: names[i],
        exact: true,
      });
      await trigger.press("Enter");
      await dialog.waitFor();
      await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement));
      if (i === 4) await dialog.locator("img").evaluate((img) => img.decode());
      await capture("dialog" + i, '[role="dialog"]');
      snapshots["dialogNames" + i] = await dialog.ariaSnapshot();
      if (checkCurrent && i === 1) {
        const copy = defaultPageCopy(locale);
        const reminder = dialog.locator("#passport-retention");
        await dialog.locator(".passport-group:has(#passport-retention) summary").press("Enter");
        assert.equal(await reminder.textContent(), copy.passportRetention);
        assert.equal(await dialog.locator(".passport-backup").innerText(), copy.passportBackup);
        assert.ok(await reminder.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      }
      if (checkCurrent && i === 2)
        assert.equal(await dialog.locator(".film-invitation").innerText(), defaultPageCopy(locale).filmInvitation);
      if (i === 2) {
        assert.equal(await dialog.locator('a[href="/instruction-library"]').count(), 1);
        if (checkCurrent) {
          const post = dialog.locator(".film-post-link");
          assert.equal(await post.count(), FILM_POST_URL ? 1 : 0);
          if (FILM_POST_URL) assert.equal(await post.getAttribute("href"), publicFilmPost(FILM_POST_URL));
        }
      }
      if (i === 3) {
        assert.equal(await dialog.getByRole("combobox").inputValue(), "2026-03-22");
        assert.equal(await dialog.locator("option").count(), 7);
        await dialog.locator('input[type="url"]').fill("https://example.org/trace");
        await dialog.locator('button[type="submit"]').click();
        await dialog.locator(".contribution-receipt").waitFor();
        await capture("receipt", ".contribution-receipt");
      }
      if (i === 4) assert.equal(await dialog.locator("img").evaluate((img) => img.naturalWidth), 720);
      if (i === 5) {
        assert.equal(await dialog.getByRole("radio").count(), 5);
        await dialog.getByRole("radio").nth(2).press("Space");
        await dialog.locator("textarea").fill("Offline test");
        await dialog.locator('button[type="submit"]').click();
        await dialog.locator(".feedback-received").waitFor();
        await capture("thanks", ".feedback-received");
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await trigger
        .evaluate(
          (button) =>
            new Promise((resolve) => requestAnimationFrame(() => resolve(button === document.activeElement))),
        )
        .then((ok) => assert.ok(ok, "Return focus: " + names[i]));
    }
    await header.locator(".language-switch").press("Enter");
    await header.getByRole("button", { name: zh ? "中文" : "EN", exact: true }).waitFor();
    assert.equal(await panel.isVisible(), false);
    await toggle.press("Enter");
    await panel.getByRole("button", { name: zh ? "Contribute" : "投稿", exact: true }).waitFor();
    await toggle.press("Escape");
    await checkIntro(zh ? "en" : "zh");
    await checkFooter(zh ? "en" : "zh");
    assert.equal(await page.locator("#date-tab-2026-03-22").getAttribute("aria-selected"), "true");
    assert.equal(await article.getAttribute("href"), snapshots.currentUrl);
    assert.deepEqual(issues, []);
    return { snapshots, boxes };
  } finally {
    await context.close();
  }
}

function compare(actual, expected) {
  const diffs = [];
  let max = 0;
  for (const [key, text] of Object.entries(actual.snapshots)) {
    if (JSON.stringify(expected.snapshots[key]) !== JSON.stringify(text)) {
      const a = JSON.stringify(text),
        b = JSON.stringify(expected.snapshots[key]);
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      diffs.push({
        key,
        old: b.slice(Math.max(0, i - 25), i + 65),
        current: a.slice(Math.max(0, i - 25), i + 65),
      });
    }
  }
  for (const [key, bounds] of Object.entries(actual.boxes)) {
    const delta = Math.max(...bounds.map((v, i) => Math.abs(v - expected.boxes[key][i])));
    max = Math.max(max, delta);
    if (delta > 1) diffs.push({ key, delta, old: expected.boxes[key], current: bounds });
  }
  return { diffs, max };
}
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
const servers = [];
try {
  for (const dir of [target, reference].filter(Boolean)) servers.push(await serve(dir));
  for (const width of widths)
    for (const locale of ["zh", "en"]) {
      const [current, old] = await Promise.all(
        servers.map(({ origin }, index) => inspect(browser, origin, width, locale, index === 0)),
      );
      const { max, diffs } = old ? compare(current, old) : { diffs: [] };
      console.log({
        width,
        locale,
        textAndControls: Object.keys(current.snapshots).length,
        boxes: Object.keys(current.boxes).length,
        maxDeltaPx: max,
        differences: diffs.length,
      });
      if (diffs.length) {
        console.error(diffs.slice(0, 8));
        process.exitCode = 1;
      }
    }
} finally {
  for (const { server } of servers) server.close();
  await browser.close();
}
