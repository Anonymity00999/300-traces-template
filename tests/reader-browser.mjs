// Run against a locally served build. All API calls and outbound navigation stay in memory.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const url = new URL(process.env.READER_URL);
assert.ok(
  url.protocol === "http:" &&
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
    !url.username &&
    !url.password,
  "READER_URL must point to a local HTTP build",
);
import { chromium } from "playwright";
import { SCRATCH_FILMS, SCRATCH_FILMS_ENABLED } from "../app/data/scratch-films.ts";
const traces = (
  await Promise.all(
    [0, 1, 2].map(async (part) =>
      JSON.parse(await readFile(new URL(`../app/data/trace-data-${part}.json`, import.meta.url), "utf8")),
    ),
  )
).flat();
const startPass = "reader-example-first-pass";
const restoredPass = "reader-example-other-pass";
const absentPass = "reader-example-missing-pass";
const failedPass = "reader-example-server-error";
const traceKey = (trace) => "trace-" + (trace.sourceId || trace.id);

function record(ids = [], readingTime = {}, found = true) {
  return { found, ids, browsingData: { ids, periodImageIds: [], periodArticleIds: [] }, readingTime };
}

async function until(predicate, message) {
  const deadline = Date.now() + 6000;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail(message);
    await delay(40);
  }
}

async function mockNetwork(context) {
  // A pass with exactly one unseen trace makes the next draw deterministic after reload.
  const records = new Map([[restoredPass, record(traces.slice(0, -1).map(traceKey))]]);
  const network = { records, failSaves: false, failedSaves: 0, unexpectedWrites: [] };
  await context.routeWebSocket("**/*", (socket) => socket.close());
  await context.route("**/*", async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== url.origin) {
      if (request.isNavigationRequest() && request.method() === "GET") {
        return route.fulfill({ contentType: "text/html", body: "<title>Offline source fixture</title>" });
      }
      return route.abort();
    }
    if (pathname === "/api/progress" && request.method() === "POST") {
      const input = request.postDataJSON();
      if (input.action === "read") {
        if (input.key === failedPass) return route.fulfill({ status: 503, json: { error: "offline" } });
        return route.fulfill({ json: records.get(input.key) || record([], {}, false) });
      }
      if (network.failSaves && input.ids.length) {
        network.failedSaves++;
        return route.abort("internetdisconnected");
      }
      const saved = record(input.ids, input.readingTime);
      const previous = records.get(input.key)?.browsingData.scratchResetAt;
      const resetAt = input.browsingData?.scratchResetAt;
      if (previous || resetAt) {
        saved.browsingData.scratchResetAt = previous && (!resetAt || previous > resetAt) ? previous : resetAt;
      }
      records.set(input.key, saved);
      return route.fulfill({ json: saved });
    }
    if (pathname === "/api/participant-export" && request.method() === "POST") {
      return route.fulfill({ json: { records: [] } });
    }
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      network.unexpectedWrites.push(pathname);
      return route.abort();
    }
    if (pathname.startsWith("/api/")) {
      return route.fulfill({ json: { items: [], traces: [], events: [], guestbook: [], records: [] } });
    }
    const asset = await route.fetch({ maxRedirects: 0, maxRetries: 3 }).catch(() => null);
    if (!asset || (asset.status() >= 300 && asset.status() < 400)) return route.abort();
    return route.fulfill({ response: asset });
  });
  return network;
}

async function localProgress(page) {
  return page.evaluate(() => {
    const key = localStorage.getItem("trace-archive-passport-v1");
    const saved = JSON.parse(localStorage.getItem("trace-archive-personal-v3:" + key));
    return { key, ids: saved?.browsingData?.ids || [], times: saved?.readingTime || {} };
  });
}

function expectedSources(film, locale) {
  const vimeo = { url: film.vimeoUrl, platform: "Vimeo" };
  const bilibili = { url: film.url, platform: locale === "zh" ? "哔哩哔哩" : "Bilibili" };
  return (locale === "zh" ? [bilibili, vimeo] : [vimeo, bilibili]).filter((source) => source.url);
}

async function checkFilmButtons(page, film, locale, activate) {
  const [preferred, other] = expectedSources(film, locale);
  const revealed = page.locator(".scratch-film-reveal");
  const watch = revealed.locator(".scratch-film-watch");
  const change = revealed.locator(".scratch-film-switch");
  assert.equal(await watch.count(), preferred ? 1 : 0);
  assert.equal(await change.count(), other ? 1 : 0);
  if (!preferred) {
    assert.ok(await revealed.locator(":scope > [role=status]").isVisible());
    return;
  }
  await page.evaluate(() => {
    window.openedFilms = [];
    window.open = (...args) => { window.openedFilms.push(args); return null; };
  });
  const checkTarget = async (source, alternative) => {
    if (alternative) {
      assert.ok((await watch.innerText()).includes(source.platform));
      assert.ok((await change.innerText()).includes(alternative.platform));
      assert.ok((await change.boundingBox()).height >= 44);
    }
    assert.ok(await revealed.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    await activate(watch);
    assert.deepEqual(await page.evaluate(() => window.openedFilms.splice(0)),
      [[source.url, "_blank", "noopener,noreferrer"]]);
  };
  await checkTarget(preferred, other);
  if (other) {
    await activate(change);
    await checkTarget(other, preferred);
    await activate(change);
    await checkTarget(preferred, other);
  }
}

async function checkSurprise(page, locale, touch, network) {
  if (!SCRATCH_FILMS_ENABLED) return;
  // Each browser context represents a different reader. Never open the external video.
  const index = touch ? 1 : 0;
  const film = SCRATCH_FILMS[index];
  const activate = (locator) => (touch ? locator.tap() : locator.press("Enter"));
  const choice = page.locator(".scratch-film-choice").nth(index);
  await activate(choice);
  const direct = page.locator(".scratch-film-access button");
  await activate(direct);
  const revealed = page.locator(".scratch-film-reveal");
  const title = locale === "zh" ? film.titleZh : film.titleEn;
  await revealed.waitFor();
  assert.equal(await revealed.getAttribute("aria-label"), title);
  assert.equal(await page.locator(".scratch-film-choice").count(), 0);
  await checkFilmButtons(page, film, locale, activate);
  await page.reload();
  await revealed.waitFor();
  assert.equal(await revealed.getAttribute("aria-label"), title);
  assert.equal(await page.locator(".scratch-film-choice").count(), 0);

  const before = await localProgress(page);
  assert.ok(before.ids.includes("film-" + film.id));
  const reset = page.locator("#scratch-films .scratch-film-reset");
  const choices = page.locator(".scratch-film-choice");
  await page.locator("#scratch-films .scratch-film-reset:enabled").waitFor();
  assert.equal((await reset.innerText()).trim(), locale === "zh" ? "还原" : "Reset");
  await activate(reset);
  await choices.first().waitFor();
  assert.equal(await choices.count(), 2);
  assert.equal(await revealed.count(), 0);
  const savedReset = () => network.records.get(before.key)?.browsingData.scratchResetAt;
  await activate(page.locator(".progress-section .sync-now:enabled"));
  await until(savedReset, "The reset was not synced to this reading pass");
  assert.equal(new Date(savedReset()).toISOString(), savedReset());
  await page.reload();
  await page.locator('.scratch-film-choices[aria-busy="false"]').waitFor();
  assert.equal(await choices.count(), 2);
  assert.deepEqual(await localProgress(page), before, "Reset must preserve the pass and its reading history");

  const other = SCRATCH_FILMS[1 - index];
  const otherTitle = locale === "zh" ? other.titleZh : other.titleEn;
  await activate(choices.nth(1 - index));
  await activate(direct);
  await revealed.waitFor();
  assert.equal(await revealed.getAttribute("aria-label"), otherTitle);
  await checkFilmButtons(page, other, locale, activate);
  await page.reload();
  await revealed.waitFor();
  assert.equal(await revealed.getAttribute("aria-label"), otherTitle);
  const after = await localProgress(page);
  assert.equal(after.key, before.key);
  assert.ok(after.ids.includes("film-" + other.id));
  assert.ok(before.ids.every((id) => after.ids.includes(id)));
  await activate(page.locator(".secondary-toggle"));
  await page.locator("#participant-export-format").selectOption("json");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    activate(page.locator(".participant-export-option .read-button")),
  ]);
  const { browsingData } = JSON.parse(await readFile(await download.path(), "utf8"));
  for (const item of SCRATCH_FILMS) {
    const entries = browsingData.filter((entry) => entry.kind === "film" && entry.id === item.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].sourceUrl, expectedSources(item, locale)[0]?.url);
  }
}

async function checkReader(browser, locale, touch) {
  const label = locale + (touch ? " touch" : " desktop");
  const context = await browser.newContext({
    viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 920 },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const activate = (locator) => (touch ? locator.tap() : locator.click());
  const failures = [];
  try {
    const network = await mockNetwork(context);
    await context.addInitScript(
      ({ origin, locale, startPass }) => {
        if (location.origin !== origin) return;
        localStorage.setItem("trace-archive-locale-v1", locale);
        if (!localStorage.getItem("trace-archive-passport-v1")) {
          localStorage.setItem("trace-archive-passport-v1", startPass);
          localStorage.setItem("trace-archive-passport-seen-v1", "yes");
        }
      },
      { origin: url.origin, locale, startPass },
    );
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on("pageerror", (error) => failures.push(error.message));
    await page.goto(url.href);
    const ready = page.locator(".archive-shell.is-ready");
    await ready.waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), locale === "zh" ? "zh-CN" : "en");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    const header = page.locator(".header-tools");
    const openTools = async () => {
      if (!(await header.locator(".reader-tools-panel").isVisible())) {
        await activate(header.locator("summary"));
      }
    };
    await openTools();
    await activate(
      header.getByRole("button", { name: locale === "zh" ? "投稿" : "Contribute", exact: true }),
    );
    const form = page.locator(".contribution-dialog");
    await form.waitFor();
    assert.equal(await form.locator("input:required").count(), 1);
    assert.ok(await form.locator("#contribution-url:required").isVisible());
    assert.equal(await form.locator("#contribution-date option").count(), 7);
    await activate(form.locator(".dialog-close"));
    await form.waitFor({ state: "detached" });

    const mode = () => page.locator("html").getAttribute("data-reading-enabled");
    assert.equal(await mode(), "off");
    await activate(header.locator(".accessibility-entry"));
    const toggle = page.getByRole("checkbox", {
      name: locale === "zh" ? "开启无障碍模式" : "Enable accessibility mode",
      exact: true,
    });
    await activate(toggle);
    await page.waitForFunction(() => document.documentElement.dataset.readingEnabled === "on");
    await activate(page.locator(".accessibility-dialog .dialog-close"));

    const card = page.locator(".trace-card");
    const source = card.locator("a.open-button");
    assert.equal(await card.getByRole("button").count(), 0, "No manual read toggle on the reading card");
    assert.match(await source.innerText(), locale === "zh" ? /穿梭/ : /Read original/);
    const sourceUrl = await source.getAttribute("href");
    const current = traces.find((trace) => trace.sourceUrl === sourceUrl);
    assert.ok(current);
    const expected = traceKey(current);
    const total = page.locator(".progress-total strong");
    assert.equal(await total.innerText(), "0");
    network.failSaves = true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const [popup] = await Promise.all([page.waitForEvent("popup"), activate(source)]);
      await popup.waitForLoadState("domcontentloaded");
      assert.equal(await popup.title(), "Offline source fixture");
      await popup.close();
      assert.equal(await total.innerText(), "1");
      const local = await localProgress(page);
      assert.deepEqual(local.ids, [expected]);
      assert.deepEqual(Object.keys(local.times), [expected]);
    }
    await activate(page.locator(".progress-section .sync-now:enabled"));
    await until(() => network.failedSaves > 0, "The offline save was not attempted");
    await context.setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    network.failSaves = false;
    await context.setOffline(false);
    try {
      await until(
        () => network.records.get(startPass)?.ids.includes(expected),
        "Reconnect did not retry the pending save",
      );
      assert.deepEqual(network.records.get(startPass).ids, [expected]);
    } catch (error) {
      failures.push(error.message);
    }

    const passDialog = page.locator(".passport-dialog:not(.contribution-dialog)");
    const openPass = async () => {
      await openTools();
      await activate(header.locator(".reader-tools-panel .quiet-link").first());
      await passDialog.waitFor();
    };
    const restore = async (value) => {
      await activate(passDialog.locator(".passport-recovery summary"));
      await passDialog.locator("input:not([type=file])").fill(value);
      await activate(passDialog.locator(".open-button"));
    };
    const checkRejected = async (value) => {
      const previous = await localProgress(page);
      await openPass();
      await restore(value);
      await page.waitForFunction(() => {
        const dialog = document.querySelector(".passport-dialog");
        return !dialog || !!dialog.querySelector('[role="status"], [role="alert"]')?.textContent.trim();
      });
      assert.deepEqual(
        await localProgress(page),
        previous,
        "Rejected pass must preserve this device's footprints",
      );
      assert.equal(await passDialog.locator("code").textContent(), previous.key);
      assert.equal(await page.locator(".notice").count(), 0, "Pass errors stay inside their dialog");
      assert.match(await passDialog.locator(":scope > .dialog-feedback[role=status]").innerText(), locale === "zh" ? /核对回执码/ : /Check your receipt code/);
      await activate(passDialog.locator(".dialog-close"));
    };
    await checkRejected("short");
    await checkRejected(failedPass);
    await openPass();
    await restore(restoredPass);
    await passDialog.waitFor({ state: "detached" });
    const restored = await localProgress(page);
    assert.equal(restored.key, restoredPass);
    assert.equal(restored.ids.length, traces.length - 1);
    await page.reload();
    await ready.waitFor();
    assert.equal(await mode(), "off", "Accessibility preferences must not auto-enable after reload");
    assert.equal(await total.innerText(), String(traces.length - 1));
    await activate(page.locator(".encounter-section .draw-button"));
    assert.equal(
      await source.getAttribute("href"),
      traces.at(-1).sourceUrl,
      "Draw the sole unread trace after reloading",
    );
    try {
      await checkRejected(absentPass);
    } catch (error) {
      failures.push("A missing pass must not replace local progress. " + error.message.split("\n")[0]);
    }
    await checkSurprise(page, locale, touch, network);
    assert.deepEqual(network.unexpectedWrites, []);
    assert.deepEqual(failures, [], label);
    console.log("PASS", label);
  } finally {
    // Reload can leave a local asset response in flight. Drain it before disposal.
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await mockNetwork(context);
    const page = await context.newPage();
    await page.goto(new URL("/?day=2026-03-21#period-events-heading", url).href);
    await page.locator(".archive-shell.is-ready").waitFor();
    await page.waitForFunction(() => {
      const y = document.getElementById("period-events-heading")?.getBoundingClientRect().top;
      return y >= 48 && y <= 240;
    }, null, { timeout: 6000 });
    assert.equal(await page.locator("#date-tab-2026-03-21").getAttribute("aria-selected"), "true");
    await page.keyboard.press("Control+Home");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.setViewportSize({ width: 350, height: 780 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => scrollY), 0, "Manual scrolling must take priority over the news link");
    console.log("PASS direct link to daily news");
    for (let i = 0; i < 2; i++) {
      await page.locator(".reader-tools > summary").click();
      await page.getByRole("button", { name: "回执码", exact: true }).click();
      await page.locator(".passport-group:has(.passport-backup) summary").press("Enter");
      await page.locator(".passport-backup").press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "participant-export-format");
      assert.equal(await page.locator("#participant-export-format option:enabled").count(), 5);
      assert.equal(await page.locator(".reader-tools-panel").isVisible(), false);
      assert.equal(await page.locator(".passport-dialog").count(), 0);
    }
    console.log("PASS reading pass to five download formats");
  } finally {
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
  const cases = ["zh", "en"].flatMap((locale) => [false, true].map((touch) => [locale, touch]));
  // Each profile exercises the full reader and opens popups. Run them in
  // order to avoid competing for the local asset server and renderer slots.
  const errors = [];
  for (const [locale, touch] of cases) {
    try {
      await checkReader(browser, locale, touch);
    } catch (error) {
      errors.push(locale + "/" + touch + " " + error.stack);
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
