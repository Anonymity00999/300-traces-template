import assert from "node:assert/strict";

import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { periodAudioUrl } from "../app/media.ts";
import { MEDIA_ALTERNATIVES } from "../app/data/media-alternatives.ts";
const items = PERIOD_AUDIO.filter(
    (e) => e.status === "approved" && !periodAudioUrl(e),
  ),
  expected = ["19:00", "07:00", "18:00", "12:00", "19:00"];
assert.equal(items.length, 8);
const dated = items.filter((e) => e.listing?.kind === "cctv");
assert.equal(dated.length, 5);
const { server, origin } = await serve(process.argv[2] || "dist");
const sets = [];
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--mute-audio", "--disable-background-networking"],
});
async function job(locale, width, enabled, manual) {
  const p = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width, height: 890 },
    isMobile: width < 600,
    hasTouch: width < 600,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(5500);
  let hit = [],
    media = 0;
  await p.addInitScript(
    ({ locale, manual }) => {
      localStorage.setItem("trace-archive-locale-v1", locale);
      localStorage.setItem("trace-archive-passport-seen-v1", "yes");
      window.copied = [];
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            if (manual) throw Error("blocked");
            window.copied.push(text);
          },
        },
      });
    },
    { locale, manual },
  );
  await p.routeWebSocket("**/*", (ws) => ws.close());
  await p.route("**/*", (r) => {
    const q = r.request(),
      u = new URL(q.url());
    if (q.resourceType() === "media") {
      media++;
      return r.abort();
    }
    if (u.origin !== origin || q.resourceType() === "image") return r.abort();
    if (u.pathname.startsWith("/api/")) return r.fulfill({ json: {} });
    return r.continue();
  });
  await p.goto(origin);
  await p.locator(".archive-shell.is-ready").waitFor({ timeout: 15000 });
  if (enabled) {
    await p.locator(".accessibility-entry").click();
    await p
      .getByRole("checkbox", {
        name: locale === "zh" ? "开启无障碍模式" : "Enable accessibility mode",
        exact: true,
      })
      .check();
    await p.keyboard.press("Escape");
  }
  await p.context().setOffline(true);
  const seen = new Set();
  for (let row of items) {
    const { id, date, listing } = row,
      alt = MEDIA_ALTERNATIVES[id],
      en = locale === "en",
      a = p.locator('article[data-audio-id="' + id + '"]');
    await p.locator("#date-tab-" + date).click();
    const pane = a.locator("details.edition-summary"),
      toggle = pane.locator("summary");
    await toggle.waitFor();
    assert.equal(await a.locator("details").count(), 1);
    const url = a.locator(".period-sound-actions a");
    assert.equal(await url.getAttribute("href"), row.sourceUrl);
    assert.equal(await url.getAttribute("target"), "_blank");
    assert.equal(
      await a.locator(".period-sound-play,.playback-confirmed").count(),
      0,
    );
    assert.equal(
      await pane.locator(".media-description-text").isVisible(),
      false,
    );
    if (listing?.kind === "cctv")
      assert.equal(
        await a.locator("time").innerText(),
        expected[dated.indexOf(row)],
      );
    if (await pane.evaluate((t) => t.open))
      throw Error("unexpected initial state");
    const rq = [];
    const rec = (q) =>
      rq.push([q.resourceType(), new URL(q.url()).pathname.slice(0, 60)]);
    p.on("request", rec);
    await toggle.press("Enter");
    const body = pane.locator(".media-description-text");
    await body.waitFor();
    assert.equal(
      (await body.textContent()).trim(),
      (en ? alt.textEn : alt.textZh).trim(),
    );
    const group = pane.locator(".transcript-language button");
    await group.nth(en ? 0 : 1).click();
    assert.equal(
      (await body.textContent()).trim(),
      (en ? alt.textZh : alt.textEn).trim(),
    );
    await group.nth(en ? 1 : 0).click();
    assert.equal(await body.getAttribute("lang"), locale);
    if (listing) {
      const name = await pane.locator("cite").innerText();
      assert.equal(
        name,
        listing.kind === "nga"
          ? "Wear & Tear: Blaklash"
          : "《中国新闻》 " + date.replaceAll("-", "") + " " + listing.time,
      );
      await pane.locator(".edition-title button").click();
      await p.waitForFunction(
        (id) =>
          document.querySelector(
            '[data-audio-id="' + id + '"] .edition-title [role=status]',
          )?.textContent,
        id,
      );
      if (manual)
        assert.equal(
          await p.evaluate(() => window.getSelection().toString()),
          name,
        );
      else assert.equal(await p.evaluate(() => window.copied.at(-1)), name);
    } else {
      assert.equal(await pane.locator(".edition-title").count(), 0);
    }
    if (
      await p.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      )
    )
      throw Error("overflow " + id + " " + width);
    assert.equal(await a.locator(".playback-confirmed").count(), 0);
    assert.equal(
      await p
        .locator(".period-sound-continuity-player")
        .evaluate((a) => a.paused && !a.hasAttribute("src")),
      true,
    );
    await toggle.press("Enter");
    assert(!(await body.isVisible()));
    p.removeListener("request", rec);
    hit.push(
      ...rq.filter((x) => x[0] !== "image" && !x[1].startsWith("/api/")),
    );
    seen.add(id);
  }
  let cards = 0,
    buttons = 0;
  for (let day = 16; day <= 22; day++) {
    await p.locator("#date-tab-2026-03-" + day).click();
    assert.equal(
      await p
        .locator(".sound-download, a[download][href*=period-audio]")
        .count(),
      0,
    );
    cards += await p.locator("article[data-audio-id]").count();
    buttons += await p
      .locator("article[data-audio-id] .period-sound-play")
      .count();
  }
  let obj = {
    locale,
    width,
    enabled,
    manual,
    seen: seen.size,
    media,
    cards,
    buttons,
    hits: hit.length,
  };
  console.log(obj, hit.slice(0, 3));
  assert.equal(cards, 37);
  assert.equal(buttons, 29);
  assert.equal(media, 0);
  assert.equal(seen.size, 8);
  assert.equal(hit.length, 0);
  sets.push(obj);
  await p.close();
}
try {
  for (const cases of [
    [
      ["zh", 390, false, false],
      ["en", 1280, false, false],
    ],
    [
      ["zh", 320, true, true],
      ["en", 320, true, true],
    ],
    [
      ["zh", 1280, true, false],
      ["en", 390, false, true],
    ],
  ]) {
    await Promise.all(cases.map((args) => job(...args)));
  }
  assert.equal(sets.length, 6);
  console.log(
    "PASS offline episode summaries, exact titles, manual copy and no media requests",
  );
} finally {
  await browser.close();
  server.close();
}
