import { build } from "vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
const result = await build({
  root: process.cwd(),
  configFile: false,
  logLevel: "error",
  plugins: [react()],
  build: { write: false, minify: false, rollupOptions: { input: "tests/fixtures/sound-sample.tsx" } },
});
const code = result.output.find((o) => o.type === "chunk").code;
const media = fs.readFileSync("public/period-audio/hpr4599-2026-03-19.mp3");
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const p = await b.newPage();
  p.setDefaultTimeout(5500);
  let mediaCalls = 0,
    broken = false;
  p.on("pageerror", (e) => console.log(String(e).slice(0, 260)));
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({
        body: '<div id="app"></div><script src="/app.js" type="module"></script>',
        contentType: "text/html",
      });
    if (u.pathname === "/app.js") return r.fulfill({ body: code, contentType: "application/javascript" });
    if (r.request().resourceType() === "media") {
      mediaCalls++;
      if (broken) return r.abort();
      return r.fulfill({ body: media, contentType: "audio/mpeg" });
    }
    return r.abort();
  });
  await p.goto("https://offline.test/");
  await p.locator(".period-sound-card").first().waitFor();
  assert.equal(mediaCalls, 0);
  const play = p.locator(".period-sound-play").nth(1);
  const ready = () =>
    p.waitForFunction(() => {
      const a = document.querySelector(".period-sound-continuity-player");
      return !a.paused && a.currentTime > 0.25;
    });
  await play.click();
  await ready();
  const start = await p.locator(".period-sound-continuity-player").evaluate((a) => a.currentTime);
  await p.click("#lang");
  await p.click("#day");
  await p.waitForFunction(
    (t) => document.querySelector(".period-sound-continuity-player").currentTime > t + 0.3,
    start,
  );
  await p.click("#film");
  assert(await p.locator(".period-sound-continuity-player").evaluate((a) => a.paused));
  await p.click(".period-sound-stop");
  await p.locator("#period-sound-heading:focus").waitFor();
  broken = true;
  await play.click();
  await p.locator(".period-sound-error").waitFor();
  assert(await p.locator(".sound-error-link").getAttribute("href"));
  broken = false;
  await play.click();
  await ready();
  assert.equal(await p.locator(".period-sound-error").count(), 0);
  await p.click(".sound-button");
  await p.waitForFunction(
    () =>
      document.querySelector(".period-sound-continuity-player").paused &&
      document.querySelector(".sound-button").getAttribute("aria-pressed") === "true",
  );
  await play.click();
  await ready();
  await p.waitForFunction(
    () =>
      document.querySelector(".sound-button").getAttribute("aria-pressed") === "false" &&
      document.querySelector("audio[loop]").paused,
  );
  assert.equal(await p.locator("#count").textContent(), "4");
  console.log(
    "PASS offline audio: no preload, real MP3, language and date continuity, film claim, stop focus, network failure source fallback + retry, ambient mutual exclusion, exactly one read per action",
  );
} finally {
  await b.close();
}
