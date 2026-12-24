import { build } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";
import fs from "node:fs";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import assert from "node:assert/strict";
const result = await build({
  root: process.cwd(),
  configFile: false,
  logLevel: "error",
  plugins: [react()],
  build: { write: false, minify: false, rollupOptions: { input: "tests/fixtures/sound-sample.tsx" } },
});
const code = result.output.find((o) => o.type === "chunk").code;
const styles = result.output.filter(o => o.type === "asset" && o.fileName.endsWith(".css"))
  .map(o => o.source).join("\n");
const episodes = new Map();
const subtitles = new Map();
for (let n = 4596; n <= 4600; n++) {
  const mp3 = "/period-audio/hpr" + n + "-2026-03-" + (16 + n - 4596) + ".mp3";
  episodes.set(mp3, fs.readFileSync("public" + mp3));
  for (const suffix of [".zh.srt", ".srt"]) {
    const path = "/accessibility/transcripts/hpr" + n + suffix;
    subtitles.set(path, fs.readFileSync("public" + path, "utf8"));
  }
}
const publisherPaths = id => ["zh", "en"].map(lang => "/accessibility/transcripts/" + id + "." + lang + ".srt");
for (const id of ["shengdong-shanghai-f1-2026-03-17", "abc-news-briefing-2026-03-20"]) {
  for (const path of publisherPaths(id)) subtitles.set(path, fs.readFileSync("public" + path, "utf8"));
}
// Compare with the local SRT blocks directly, independently of the app's cue parser.
function cue(number, lang, index) {
  const path = "/accessibility/transcripts/hpr" + number + (lang === "zh" ? ".zh.srt" : ".srt");
  return subtitles.get(path).replace(/\r/g, "").split(/\n\s*\n/)[index].split("\n").slice(2).join(" ").trim();
}

function audioResponse(route, bytes) {
  // Support native media seeks, including Chrome's initial bytes=0- request.
  const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range || "");
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
  if (start > end)
    return route.fulfill({ status: 416, headers: { "content-range": "bytes */" + bytes.length } });
  const headers = { "accept-ranges": "bytes" };
  if (range) headers["content-range"] = "bytes " + start + "-" + end + "/" + bytes.length;
  return route.fulfill({
    status: range ? 206 : 200,
    contentType: "audio/mpeg",
    headers,
    body: bytes.subarray(start, end + 1),
  });
}

async function checkFloatingCaptions(page) {
  // A fresh document reuses the offline routes without affecting the read-count assertions.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("https://offline.test/");
  await page.addStyleTag({ content: "#app { padding-block: 180vh } * { box-sizing: border-box }" });
  const player = page.locator(".period-sound-continuity-player");
  const captions = page.locator(".audio-captions");
  const anchor = page.locator(".audio-caption-anchor");
  const inline = anchor.locator(".audio-captions:not(.is-floating)");
  const floating = page.locator(".audio-captions.is-floating");
  const toggle = page.locator("select.audio-caption-select");

  async function inPlace() {
    await inline.waitFor();
    await page.waitForFunction(() => {
      const rect = document.querySelector(".audio-caption-anchor")?.getBoundingClientRect();
      return rect && rect.bottom > 0 && rect.top < innerHeight;
    });
    assert.equal(await captions.count(), 1);
  }
  async function center() {
    await anchor.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await inPlace();
  }
  async function leave(down) {
    await page.evaluate(past => window.scrollTo({
      top: past ? document.documentElement.scrollHeight : 0, behavior: "instant",
    }), down);
    await floating.waitFor();
    assert.equal(await captions.count(), 1, "Only one caption panel may exist");
    assert.ok(await anchor.evaluate((el, past) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && (past ? r.bottom <= 0 : r.top >= innerHeight);
    }, down), "An offscreen anchor retains its height");
    assert.ok(await floating.evaluate(el => {
      const r = el.getBoundingClientRect();
      return !el.closest("#app") && getComputedStyle(el).position === "fixed" &&
        r.left >= -1 && r.right <= innerWidth + 1 && r.top >= 0 &&
        r.bottom <= innerHeight + 1 && r.bottom > innerHeight * .8;
    }), "The portal stays within the lower edge of the viewport");
  }

  assert.equal(await toggle.count(), 1);
  await toggle.selectOption("both");
  await page.locator('[data-audio-id="hpr4596-2026-03-16"] .period-sound-play').click();
  await captions.locator("[lang=en]").filter({ hasText: cue(4596, "en", 0) }).waitFor();
  await center();
  await leave(true);
  await floating.locator("select").selectOption("zh");
  await floating.locator(".audio-caption-return").click();
  await inPlace();
  assert.equal(await inline.locator("select").inputValue(), "zh");
  await leave(false);
  assert.equal(await floating.locator("select").inputValue(), "zh");
  await center();
  await leave(true);
  await player.evaluate(a => a.pause());
  await floating.waitFor({ state: "detached" });
  await player.evaluate(a => a.play());
  await floating.locator("select").focus();
  await floating.locator("select").selectOption("off");
  await captions.waitFor({ state: "detached" });
  assert.equal(await toggle.inputValue(), "off");
  assert.ok(await toggle.evaluate(el => document.activeElement === el), "CC retains keyboard focus after leaving the dock");
  assert.equal(await player.evaluate(a => a.paused), false, "Closing captions keeps audio playing");

  await toggle.selectOption("both");
  await center();
  await leave(false);
  await player.evaluate(a => { a.currentTime = a.duration; });
  await page.waitForFunction(() => document.querySelector(".period-sound-continuity-player").ended);
  await floating.waitFor({ state: "detached" });
  assert.equal(await page.locator("body").getAttribute("data-finished"), null,
    "Seeking to the end must not mark a recording complete");
  await page.click("#day");
  await page.locator('[data-audio-id="hpr4597-2026-03-17"] .period-sound-play').click();
  await center();
  await leave(true);
  // Avoid Playwright auto-scrolling to the card, which would dismiss the portal before the switch.
  await page.locator('[data-audio-id="shengdong-shanghai-f1-2026-03-17"] .period-sound-play')
    .evaluate(button => button.click());
  await page.locator(".audio-summary").waitFor();
  await floating.locator("[lang=en]").filter({ hasText: /[A-Za-z]/ }).waitFor();
  assert.equal(await toggle.count(), 1, "One menu follows the new recording");
  assert.equal(await toggle.inputValue(), "both");
  assert.equal(await captions.locator(".audio-caption-retry").count(), 0);
  assert.doesNotMatch(await captions.innerText(), /Hacker Public Radio/i);
}

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const p = await b.newPage();
  p.setDefaultTimeout(5500);
  let mediaCalls = 0,
    broken = false,
    heldResponse;
  const errors = [], requests = [];
  const en = "/accessibility/transcripts/hpr4596.srt";
  const zh = "/accessibility/transcripts/hpr4596.zh.srt";
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.origin === "https://offline.test" && u.pathname === "/")
      return r.fulfill({
        body: '<style>' + styles + '</style><div id="app"></div><script src="/app.js" type="module"></script>',
        contentType: "text/html",
      });
    if (u.origin === "https://offline.test" && u.pathname === "/app.js")
      return r.fulfill({ body: code, contentType: "application/javascript" });
    if (u.origin === "https://offline.test" && u.pathname.startsWith("/accessibility/transcripts/")) {
      requests.push(u.pathname);
      if (u.pathname === zh && requests.filter(path => path === zh).length === 1)
        return r.fulfill({ status: 503, body: "Temporary failure" });
      if (!subtitles.has(u.pathname)) return r.abort();
      return r.fulfill({ body: subtitles.get(u.pathname), contentType: "text/plain; charset=utf-8" });
    }
    if (r.request().resourceType() === "media") {
      mediaCalls++;
      if (heldResponse) await heldResponse;
      if (broken) return r.abort();
      // Publisher and ambient requests use a local stand-in. Never contact the publisher.
      return audioResponse(r, episodes.get(u.pathname) ?? episodes.get("/period-audio/hpr4599-2026-03-19.mp3"));
    }
    return r.abort();
  });
  await p.goto("https://offline.test/");
  await p.locator(".period-sound-card").first().waitFor();
  assert.equal(mediaCalls, 0);
  assert.deepEqual(requests, []);
  const player = p.locator(".period-sound-continuity-player");
  const cc = p.locator("select.audio-caption-select");
  const retry = p.locator(".audio-caption-retry");
  const captions = p.locator(".audio-captions");
  const bar = p.locator(".period-sound-continuity");
  const ambient = p.locator(".sound-button");
  // Keep the network response pending until the visible state and any further
  // user action have been checked. No dependency on the speed of the decoder.
  async function whileLoading(button, label, action) {
    const gate = Promise.withResolvers();
    heldResponse = gate.promise;
    try {
      await Promise.all([
        p.waitForRequest(request => request.resourceType() === "media"),
        button.click(),
      ]);
      await button.filter({ hasText: label }).waitFor();
      if (button !== ambient) await bar.filter({ hasText: label }).waitFor();
      await action?.();
    } finally {
      heldResponse = undefined;
      gate.resolve();
    }
  }
  async function checkPlaying(button) {
    await button.and(p.locator('[aria-pressed="true"]')).waitFor();
    for (const control of button === ambient ? [button] : [button, bar]) {
      await control.filter({ hasText: /Loading|Buffering|加载中|缓冲中/i }).waitFor({ state: "hidden" });
    }
  }
  async function checkPair(number, index = 0) {
    for (const lang of ["zh", "en"])
      await captions.locator("[lang=" + lang + "]").filter({ hasText: cue(number, lang, index) }).waitFor();
    assert.equal(await cc.inputValue(), "both");
    assert.equal(await captions.locator("[lang=zh]:visible, [lang=en]:visible").count(), 2);
  }
  const play = p.locator(".period-sound-play").nth(1);
  const ready = () =>
    p.waitForFunction(() => {
      const a = document.querySelector(".period-sound-continuity-player");
      return !a.paused && a.currentTime > 0.25;
    });
  const firstEpisode = p.locator('[data-audio-id="hpr4596-2026-03-16"] .period-sound-play');
  await whileLoading(firstEpisode, "Loading");
  await ready();
  await checkPlaying(firstEpisode);
  // Exercise the mid-playback event handlers without relying on a genuine network stall.
  await player.dispatchEvent("waiting");
  await firstEpisode.filter({ hasText: "Buffering" }).waitFor();
  await player.dispatchEvent("playing");
  await checkPlaying(firstEpisode);
  assert.equal(await p.locator(".media-text-alternative").count(), 0, "Ordinary mode");
  assert.equal(await cc.inputValue(), "off");
  assert.deepEqual(requests, [], "Playback alone must not download text or captions");
  assert.deepEqual(await cc.locator("option").evaluateAll(options => options.map(o => o.value)),
    ["off", "both", "zh", "en"]);
  await cc.selectOption("both");
  await retry.waitFor();
  await captions.locator("[lang=en]").filter({ hasText: cue(4596, "en", 0) }).waitFor();
  assert.deepEqual([...requests].sort(), [en, zh].sort());
  assert.equal(await player.evaluate(a => a.paused), false);
  await retry.click();
  await checkPair(4596);
  await retry.waitFor({ state: "hidden" });
  assert.deepEqual([...requests].sort(), [en, zh, zh].sort(), "Only the failed language is retried");
  await cc.selectOption("off");
  assert.equal(await cc.inputValue(), "off");
  await captions.waitFor({ state: "hidden" });
  await cc.selectOption("both");
  await checkPair(4596);
  // Both seventh cues cover 45.78–56.04 s. Let real seeked/timeupdate events change the lines.
  await player.evaluate(a => { a.currentTime = 47; });
  await checkPair(4596, 6);
  const mode = captions.locator("select");
  await mode.selectOption("zh");
  assert.equal(await captions.locator("[lang=en]").count(), 0);
  assert.equal(await captions.locator("[lang=zh]").count(), 1);
  const start = await player.evaluate(a => a.currentTime);
  assert.ok(start >= 46 && start < 56);
  await p.click("#lang");
  await p.click("#day");
  await p.waitForFunction(
    (t) => document.querySelector(".period-sound-continuity-player").currentTime > t + 0.3,
    start,
  );
  await captions.locator("select").waitFor();
  assert.equal(await mode.inputValue(), "zh", "The selected caption language survives navigation");
  await mode.selectOption("both");
  await checkPair(4596, 6);
  assert.equal(await player.evaluate(a => a.paused), false);
  assert.deepEqual([...requests].sort(), [en, zh, zh].sort(), "Toggling and navigation reuse the tracks");
  assert.equal(await p.locator("#count").textContent(), "1", "CC actions never record another read");
  await p.click("#film");
  assert(await p.locator(".period-sound-continuity-player").evaluate((a) => a.paused));
  await p.click(".period-sound-stop");
  await p.locator("#period-sound-heading:focus").waitFor();
  broken = true;
  await whileLoading(play, "加载中");
  await p.locator(".period-sound-error").waitFor();
  assert.equal(await p.locator("#count").textContent(), "1", "A failed request is not a read");
  const episode = PERIOD_AUDIO.find(item => item.id === "weknownothing-spring-2026-03-17");
  const fallback = await p.locator(".sound-error-link").evaluateAll(links => links.map(link => link.href));
  assert.deepEqual(fallback.sort(), [episode.sourceUrl, episode.alternatePage.url].sort(),
    "Both the source and the alternate episode should remain available");
  broken = false;
  await whileLoading(play, "加载中");
  await ready();
  await checkPlaying(play);
  assert.equal(await p.locator("#count").textContent(), "2", "A confirmed retry adds one read");
  assert.equal(await p.locator(".period-sound-error").count(), 0);
  await whileLoading(ambient, "加载中");
  await p.waitForFunction(
    () =>
      document.querySelector(".period-sound-continuity-player").paused &&
      document.querySelector(".sound-button").getAttribute("aria-pressed") === "true",
  );
  await checkPlaying(ambient);
  await play.click();
  await ready();
  await p.waitForFunction(
    () =>
      document.querySelector(".sound-button").getAttribute("aria-pressed") === "false" &&
      document.querySelector("audio[loop]").paused,
  );
  await checkPlaying(play);
  assert.equal(await p.locator("#count").textContent(), "3", "Only the confirmed resume adds a read");
  assert.equal(await cc.count(), 1, "Only the active programme has a CC menu");
  const cancel = p.locator(".period-sound-play").first();
  await whileLoading(cancel, "加载中", async () => {
    await cancel.click();
    await p.waitForFunction(() => document.querySelector(".period-sound-continuity-player").paused);
    await cancel.filter({ hasText: "加载中" }).waitFor({ state: "hidden" });
    assert.equal(await cancel.getAttribute("aria-pressed"), "false");
  });
  assert.equal(await p.locator("#count").textContent(), "3", "Cancellation cannot add a read");
  const previous = p.locator(".period-sound-play").nth(2);
  const next = p.locator('[data-audio-id="hpr4597-2026-03-17"]');
  const nextPlay = next.locator(".period-sound-play");
  await whileLoading(previous, "加载中", async () => {
    await Promise.all([
      p.waitForRequest(request => request.url().endsWith("/hpr4597-2026-03-17.mp3")),
      nextPlay.click(),
    ]);
    await nextPlay.filter({ hasText: "加载中" }).waitFor();
    assert.doesNotMatch(await previous.innerText(), /加载中/);
    assert.match(await bar.innerText(), /加载中/);
  });
  await ready();
  await checkPlaying(nextPlay);
  assert.match(await player.evaluate(a => a.currentSrc), /hpr4597-2026-03-17\.mp3$/);
  await checkPair(4597);
  for (const day of [18, 19, 20]) {
    await p.click("#day-" + day);
    const number = 4596 + day - 16;
    await p.locator('[data-audio-id="hpr' + number + '-2026-03-' + day + '"] .period-sound-play').click();
    await ready();
    assert.equal(await cc.inputValue(), "both");
    await checkPair(number);
  }
  await p.locator('[data-audio-id="abc-news-briefing-2026-03-20"] .period-sound-play').click();
  await ready();
  assert.equal(await cc.count(), 1);
  assert.equal(await cc.inputValue(), "both");
  const files = publisherPaths("abc-news-briefing-2026-03-20");
  await p.waitForFunction(() => !!document.querySelector(".audio-captions [lang=en]") &&
    !["", "…"].includes(document.querySelector(".audio-captions [lang=en]").textContent));
  assert.ok(files.every(path => requests.includes(path)));
  for (const [i, lang] of ["zh", "en"].entries()) {
    const actual = await captions.locator("[lang=" + lang + "]").innerText();
    assert.ok(actual && subtitles.get(files[i]).includes(actual));
  }
  await cc.selectOption("en");
  assert.equal(await captions.locator("[lang=zh]").count(), 0);
  assert.equal(await captions.locator("[lang=en]").count(), 1);
  assert.equal(await player.evaluate(a => a.paused), false);
  const summary = p.locator(".audio-summary");
  assert.equal(await summary.count(), 1);
  await summary.locator("summary").click();
  for (const lang of ["zh", "en"]) assert.ok(await summary.locator("p[lang=" + lang + "]").isVisible());
  await checkFloatingCaptions(p);
  assert.deepEqual(errors, []);
  console.log(
    "PASS offline audio: loading, buffering, cancellation, switching, no preload, real MP3 and bilingual SRT for HPR 4596–4600, unified CC menu for local and publisher audio, seek, retry and cleanup, language and date continuity, film claim, stop focus, network failure source fallback + retry, ambient mutual exclusion, exactly one read per action",
  );
} finally {
  await b.close();
}
