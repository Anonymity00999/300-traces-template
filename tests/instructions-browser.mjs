import assert from "node:assert/strict";
import { chromium } from "playwright";
import { FILM_POST_URL, publicFilmPost } from "../app/data/film-post.ts";
import { serve } from "./serve-build.mjs";

const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const library = "/instruction-library/index.html";
const key = "300-traces-instruction-library-v1";
const errors = [];
try {
  for (const locale of ["zh", "en"]) {
    const page = await browser.newPage({ viewport: { width: 320, height: 780 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(6000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (request) => {
      if (request.method() !== "GET" || !request.url().startsWith(origin + "/"))
        errors.push("Unexpected request");
    });
    await page.addInitScript(
      ({ key, locale }) => {
        if (localStorage.getItem(key)) return;
        localStorage.setItem("trace-archive-locale-v1", locale);
        localStorage.setItem("300-traces-accessibility-v1", JSON.stringify({ textSize: "larger" }));
        localStorage.setItem(
          key,
          JSON.stringify([{ id: "old", instruction: "Legacy card", createdAt: "2026-03-22T20:00:00Z" }]),
        );
      },
      { key, locale },
    );
    await page.goto(origin + library);
    const zh = locale === "zh";
    const form = page.locator(".instruction-library-form");
    const pinned = page.locator(".instruction-card.is-fixed");
    assert.match(await pinned.innerText(), zh ? /知乎活动帖的评论区/ : /comments on the Zhihu event post/);
    const post = pinned.locator(".film-post-link");
    assert.equal(await post.count(), FILM_POST_URL ? 1 : 0);
    assert.equal(await page.locator(".instruction-card:not(.is-fixed) .film-post-link").count(), 0);
    if (FILM_POST_URL) {
      assert.equal(await post.getAttribute("href"), publicFilmPost(FILM_POST_URL));
      assert.equal(await post.getAttribute("rel"), "noopener noreferrer");
      assert.match(await post.innerText(), zh ? /知乎活动帖/ : /Invite someone on Zhihu/);
    }
    const old = page.getByRole("article", { name: "Legacy card" });
    const added = page.getByRole("article", { name: "New card" });
    const step = (card, value) => card.locator('input[value="' + value + '"]');
    const checkWidth = async () =>
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.locator(".accessibility-entry").click();
    await page
      .getByRole("checkbox", { name: zh ? "开启无障碍模式" : "Enable accessibility mode", exact: true })
      .check();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("html").getAttribute("data-reading-size"), "larger");
    assert.ok(await step(old, "ready").isChecked());
    await page.locator(".instruction-library-contribute summary").press("Enter");
    await form.locator("textarea").fill("New card");
    await form.locator("button[type=submit]").press("Enter");
    await form.locator('[role="status"] .delivery-mark').waitFor();
    assert.match(await form.innerText(), zh ? /此浏览器/ : /this browser/);
    await checkWidth();
    await form.locator(".instruction-view").press("Enter");
    assert.equal(await added.evaluate((card) => card === document.activeElement), true);
    await step(added, "ready").press("ArrowRight");
    await step(old, "done").check();
    await step(pinned, "done").check();
    await pinned.locator('[role="status"] .delivery-mark').waitFor();
    assert.match(await pinned.innerText(), zh ? /完成了/ : /Done!/);
    assert.equal(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).length, key), 2);
    await checkWidth();
    await page.reload();
    assert.ok(await step(pinned, "done").isChecked());
    assert.ok(await step(old, "done").isChecked());
    assert.ok(await step(added, "started").isChecked());
    // The library can be a reader's first stop. Its newly created local
    // pass must own both edited legacy cards and new cards, without requests.
    const passKey = "trace-archive-passport-v1";
    const pass = await page.evaluate(key => localStorage.getItem(key), passKey);
    assert.match(pass, /^[a-zA-Z0-9_-]{16,80}$/);
    await page.evaluate(key => localStorage.setItem(key, "a-different-reading-pass"), passKey);
    await page.reload();
    assert.ok(await step(pinned, "ready").isChecked());
    assert.equal(await old.count() + await added.count(), 0);
    await page.evaluate(({ key, pass }) => localStorage.setItem(key, pass), { key: passKey, pass });
    await page.reload();
    assert.ok(await step(pinned, "done").isChecked());
    assert.ok(await step(old, "done").isChecked());
    assert.ok(await step(added, "started").isChecked());
    await step(old, "ready").check();
    await page.reload();
    assert.ok(await step(old, "ready").isChecked());
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Storage unavailable", "QuotaExceededError");
      };
    });
    for (const card of [old, pinned]) {
      await step(card, "started").check();
      assert.match(await card.getByRole("status").innerText(), zh ? /本次页面/ : /this page/);
      assert.equal(await card.locator(".delivery-mark").count(), 0);
    }
    await page.reload();
    assert.ok(await step(old, "ready").isChecked());
    assert.ok(await step(pinned, "done").isChecked());
    await page.close();
    console.log("PASS local instruction receipts, progress, undo and storage refusal", locale);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
}
