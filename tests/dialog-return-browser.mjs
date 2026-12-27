// Smoke test for pointer, keyboard and touch activation. Local fixture only.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const { origin, hostname, protocol } = new URL(process.argv[2]);
assert.equal(hostname, "127.0.0.1");
assert.equal(protocol, "http:");
const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio", "--disable-background-networking"] });
try {
  for (const [width, lang, action] of [[390, "zh", "touch"], [906, "en", "pointer"], [1280, "zh", "keyboard"]]) {
    const page = await browser.newPage({
      viewport: { width, height: 844 }, hasTouch: action === "touch", reducedMotion: "reduce", serviceWorkers: "block",
    });
    const activate = button => action === "touch" ? button.tap() : action === "keyboard" ? button.press("Enter") : button.click();
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    await page.route("**/*", route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin || req.resourceType() === "media") return route.abort();
      if (url.pathname.startsWith("/api/")) {
        return route.fulfill({ json: { found: true, ids: [], items: [], events: [], traces: [], readingTime: {} } });
      }
      return req.method() === "GET" ? route.continue() : route.abort();
    });
    await page.addInitScript(locale => {
      localStorage.setItem("trace-archive-passport-seen-v1", "yes");
      localStorage.setItem("trace-archive-locale-v1", locale);
    }, lang);
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.locator(".archive-shell.is-ready").waitFor();
    const tools = page.locator("details.reader-tools");
    const settings = page.locator(".accessibility-entry").first();
    const buttons = tools.locator(".reader-tools-panel > button");
    assert.equal(await buttons.count(), 5);
    for (let index = -1; index < 5; index++) {
      if (index >= 0 && !await tools.evaluate(node => node.open)) await activate(tools.locator("summary"));
      const trigger = index === -1 ? settings : buttons.nth(index);
      assert.equal(await trigger.getAttribute("aria-haspopup"), "dialog");
      await activate(trigger);
      await page.waitForFunction(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement));
      assert.equal(await trigger.getAttribute("aria-expanded"), "true");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
      await page.waitForFunction(button => document.activeElement === button, await trigger.elementHandle());
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
    }
    if (await tools.evaluate(node => node.open)) await page.keyboard.press("Escape");
    await activate(settings);
    await activate(page.locator(".accessibility-dialog nav button").nth(1));
    await page.waitForFunction(() => document.activeElement === document.getElementById("encounter-heading"));
    assert.deepEqual(errors, []);
    await page.close();
    console.log("PASS dialog return and explicit navigation", lang, action);
  }
} finally {
  await browser.close();
}
