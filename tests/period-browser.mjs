import { build } from "vite";
import react from "@vitejs/plugin-react";
const { chromium } = await import(process.env.PLAYWRIGHT_ENTRY || "playwright");
import fs from "node:fs";
import assert from "node:assert/strict";
import { PERIOD_EVENTS } from "../app/data/period-events.ts";
import { traceSourceLabel } from "../app/reader-labels.ts";
const result = await build({
  root: process.cwd(),
  configFile: false,
  logLevel: "error",
  plugins: [react()],
  build: { write: false, minify: false, rollupOptions: { input: "tests/fixtures/period-sample.tsx" } },
});
const code = result.output.find((o) => o.type === "chunk").code;
const styles = result.output.filter((o) => o.type === "asset" && o.fileName.endsWith(".css"))
  .map((o) => o.source).join("\n");
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const p = await b.newPage();
  p.setDefaultTimeout(12000);
  // Always exercise deferred images, regardless of the host's current RTT.
  await p.addInitScript(() => Object.defineProperty(navigator, "connection", {
    value: { saveData: true },
  }));
  const failures = [];
  p.on("pageerror", (e) => failures.push(String(e).slice(0, 150)));
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({
        body: '<div class="held-water"><div id="app" class="archive-content"></div></div><script src="/app.js" type="module"></script>',
        contentType: "text/html",
      });
    if (u.pathname === "/app.js") return r.fulfill({ body: code, contentType: "application/javascript" });
    if (u.pathname.startsWith("/period-images/")) {
      const mime = u.pathname.endsWith(".png") ? "image/png" : u.pathname.endsWith(".webp") ? "image/webp" : "image/jpeg";
      return r.fulfill({ body: fs.readFileSync("public" + u.pathname), contentType: mime });
    }
    return r.abort();
  });
  await p.goto("https://offline.test/");
  await p.addStyleTag({ content: styles });
  const tabs = p.getByRole("tab");
  assert.deepEqual(await tabs.locator(".period-timeline-date").allTextContents(), ["16","17","18","19","20","21","22"]);
  assert.equal(await p.locator(".month-label").innerText(), "2026年3月");
  assert.match(await tabs.first().getAttribute("aria-label"), /^3月16日 \d+$/);
  const checkWidth = async (width) => {
    await p.setViewportSize({width, height: 860});
    assert.ok(await tabs.evaluateAll(buttons => buttons.length === 7 && buttons.every(button => {
      const box = button.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.height >= 44 && box.top === buttons[0].getBoundingClientRect().top;
    })), `All seven date tabs must fit in one row at ${width}px`);
  };
  for (const width of [1440, 320, 390]) await checkWidth(width);
  await p.locator(".period-image-primary img").waitFor();
  await p.waitForFunction(() => document.querySelector("#count").innerText === "1:3:");
  // A keyed replacement has no src until the proximity observer fires.
  // Wait for the next decoded frame, never count a placeholder as an image.
  async function getPhoto(previous = null) {
    const photo = p.locator(".period-image-primary img");
    await photo.scrollIntoViewIfNeeded();
    await p.waitForFunction(old => {
      const el = document.querySelector('.period-image-primary[data-state="ready"] img');
      return el?.getAttribute("src") && el.getAttribute("src") !== old &&
        el.complete && el.naturalWidth > 0;
    }, previous);
    const src = await photo.getAttribute("src");
    assert.ok(src && src.startsWith("/period-images/"), "Missing photograph source");
    return src;
  }
  const photo = await getPhoto();
  const cards = () => p.locator(".period-fragment-main").evaluateAll((as) => as.map((a) => a.href));
  const group = await cards();
  assert.equal(await p.locator("#week-contributions .period-event-main").count(), 1);
  assert.equal(await p.locator('.period-events a[href$="/submission"]').count(), 0);
  const nextImage = p.locator(".period-image-controls button");
  await nextImage.evaluate(button => button.scrollIntoView({block: "center", behavior: "instant"}));
  const anchor = (await nextImage.boundingBox()).y;
  await nextImage.click();
  await getPhoto(photo);
  assert.match(await p.locator(".sr-only[role=status]").innerText(), /^图片:/);
  assert.ok(Math.abs((await nextImage.boundingBox()).y - anchor) <= 1, "Refresh stays under the pointer");
  await p.click(".period-article-refresh");
  assert.equal((await cards()).filter((x) => group.includes(x)).length, 0);
  assert.match(await p.locator(".sr-only[role=status]").innerText(), /^文章:/);
  await p.waitForFunction(() => document.querySelector("#count").innerText === "2:6:");
  await p.evaluate(() => {
    for (const type of ["click", "auxclick"])
      document.addEventListener(type, (e) => e.preventDefault(), true);
  });
  for (const [s, button] of [
    [".period-image-primary", 0],
    [".period-content-actions a", 1],
    [".period-fragment-main", 0],
    [".period-events a", 1],
    [".period-events a", 2],
    ["#week-contributions a", 0],
  ]) {
    await p
      .locator(s)
      .first()
      .dispatchEvent(button === 0 ? "click" : "auxclick", { button });
  }
  const counts = await p.locator("#count").innerText();
  assert.match(counts, /^2:6:image:([^,]+),image:\1,trace:[^,]+,event:[^,]+,event:x$/);
  await p.click("#lang");
  assert.equal(await p.locator(".month-label").innerText(), "March 2026");
  assert.match(await tabs.first().getAttribute("aria-label"), /^16 Mar, \d+ traces?$/);
  await p.locator("[role=tab][aria-selected=true]").press("ArrowRight");
  assert.equal(await p.locator("#week-contributions").count(), 0);
  assert.equal(await p.locator("[role=tab]:focus").getAttribute("aria-selected"), "true");
  await checkWidth(1440);
  const seenImages = new Set();
  for (let n = 16; n <= 22; n++) {
    await p.click("#date-tab-2026-03-" + n);
    await p.waitForFunction(
      () =>
        document.querySelectorAll(".period-fragment-main").length === 3 &&
        document.querySelector(".period-image-primary img")?.naturalWidth > 0,
    );
    const count = [7,8,8,7,8,10,8][n - 16];
    const stories = PERIOD_EVENTS.filter(event => event.date === "2026-03-" + n);
    const links = p.locator(".period-events .period-event-main");
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.getAttribute("href"))), stories.map(e => e.sourceUrl));
    assert.deepEqual(await links.locator("strong").allTextContents(), stories.map(e => e.titleEn));
    assert.deepEqual(await links.locator(".period-fragment-meta").allTextContents(), stories.map(e => traceSourceLabel(e.sourceLabel, "en")));
    await p.click("#lang");
    assert.deepEqual(await links.locator("strong").allTextContents(), stories.map(e => e.titleZh));
    assert.deepEqual(await links.locator(".period-fragment-meta").allTextContents(), stories.map(e => e.sourceLabel));
    await p.click("#lang");
    let previous = null;
    for (let i = 0; i < count; i++) {
      const img = p.locator(".period-image-primary img");
      const src = await getPhoto(previous);
      previous = src;
      assert.ok(!seenImages.has(src), "No early repeats in the day's cycle: " + src);
      seenImages.add(src);
      assert.ok(await img.evaluate(async image => {
        await image.decode();
        const box = image.getBoundingClientRect();
        const stack = image.closest(".period-image-stack").getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.width <= image.naturalWidth + 1 &&
          box.height <= image.naturalHeight + 1 && box.width <= stack.width + 1 && box.height <= stack.height + 1 &&
          Math.abs(box.width * image.naturalHeight / image.naturalWidth - box.height) < 1 &&
          getComputedStyle(image).objectFit === "contain";
      }), "Display the complete image at or below native resolution: " + src);
      if (i < count - 1) await nextImage.click();
    }
  }
  assert.equal(seenImages.size,56);
  assert.ok(await p.locator(".period-image-card figcaption small").evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 13));
  await p.click("#empty");
  await p.locator(".period-article-refresh:disabled").waitFor();
  assert.deepEqual(failures, []);
  console.log(
    "PASS: 7 dates at 320/390/1440px, 56 complete images at native size or smaller, stable refresh, bilingual labels, keyboard, primary/middle links, contributions and empty state.",
  );
} finally {
  await b.close();
}
