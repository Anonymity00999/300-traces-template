import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const language of ["zh", "en"]) {
    const zh = language === "zh";
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({
        viewport: { width, height: 740 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      await page.addInitScript(locale => {
        localStorage.setItem("trace-archive-locale-v1", locale);
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: async text => { window.testReceiptCopy = text; } }
        });
        localStorage.setItem("trace-archive-passport-v1", "receipt-fixture-very-long-identifier-00001234");
      }, language);
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith("/api/")) return route.fulfill({ json: { found: true, ids: [] } });
        return route.continue();
      });
      await page.goto(origin);
      await page.locator(".archive-shell.is-ready").waitFor();
      const tools = page.locator(".reader-tools");
      await tools.locator("summary").press("Enter");
      const trigger = tools.getByRole("button", { name: zh ? "回执码" : "Receipt code", exact: true });
      await trigger.press("Enter");
      const dialog = page.locator(".passport-dialog:not(.contribution-dialog)");
      await dialog.waitFor();
      const groups = dialog.locator(".passport-group");
      assert.equal(await groups.count(), 2);
      assert.equal(await dialog.locator("details[open]").count(), 0);
      const copy = dialog.locator(".passport-code-row .read-button");
      await copy.press("Enter");
      await page.waitForFunction(() => window.testReceiptCopy, null, {timeout: 5000});
      assert.equal(await page.evaluate(() => window.testReceiptCopy),
        await dialog.locator(".passport-code-row code").innerText());
      assert.equal(await dialog.locator(".receipt-progress summary").count(), 2);
      assert.equal(await dialog.locator(".letter-progress summary").innerText(),
        zh ? "查看与补充反馈" : "Review or update feedback");
      const fits = el => el.scrollWidth <= el.clientWidth + 1;
      assert.ok(await dialog.locator(".passport-code-row code").evaluate(fits));
      assert.ok(await dialog.evaluate(fits));
      const recovery = groups.nth(0);
      await recovery.locator("summary").press("Enter");
      assert.equal(await recovery.locator("input").getAttribute("aria-describedby"), "passport-switch-note");
      assert.equal(await recovery.locator("#passport-switch-note").isVisible(), true);
      assert.ok(await dialog.evaluate(fits));
      await recovery.locator("summary").press("Enter");
      const backup = groups.nth(1);
      await backup.locator("summary").press("Enter");
      assert.equal(await backup.locator(".history-choose").isVisible(), true);
      assert.equal(await backup.locator(".passport-backup").isVisible(), true);
      assert.ok(await dialog.evaluate(fits));
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await page.close();
    }
  }
  console.log("PASS receipt layout, copy, recovery, backup and export in both languages at 320, 390 and 1280px");
} finally {
  await browser.close();
  server.close();
}
