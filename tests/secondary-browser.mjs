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
  build: { write: false, minify: false, rollupOptions: { input: "tests/fixtures/secondary-sample.tsx" } },
});
const code = result.output.find((o) => o.type === "chunk").code;
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const p = await b.newPage();
  p.setDefaultTimeout(4200);
  let sent = [],
    exports = [],
    status = 200;
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e).slice(0, 120)));
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({
        body: '<div id="app"></div><script src="/app.js" type="module"></script>',
        contentType: "text/html",
      });
    if (u.pathname === "/app.js") return r.fulfill({ body: code, contentType: "application/javascript" });
    if (u.pathname === "/api/guestbook") {
      sent.push(r.request().postDataJSON());
      return r.fulfill({ status, json: { ok: status === 200 } });
    }
    if (u.pathname === "/api/participant-export") {
      exports.push(r.request().postDataJSON());
      return r.fulfill({
        json: { records: [{ id: "demo", title: "投稿测试", privateField: "EXCLUDED" }] },
      });
    }
    return r.abort();
  });
  await p.goto("https://offline.test/");
  const open = p.locator("#open");
  await open.press("Enter");
  await p.locator(".feedback-field-optional").first().waitFor();
  assert.equal(await p.locator(".feedback-field-optional").count(), 2);
  await p.getByRole("radio").first().press("Home");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("ArrowDown");
  assert.equal(await p.getByRole("radio", { checked: true }).getAttribute("data-star"), "3");
  await p.fill("[name=message]", "draft");
  await p.fill("[name=contact]", "invalid");
  await p.click(".submit-button");
  await p.locator("#feedback-contact-error").waitFor();
  assert.equal(sent.length, 0);
  await p.fill("[name=contact]", "");
  status = 400;
  await p.click(".submit-button");
  await p.locator(".dialog-feedback[role=alert]:focus").waitFor();
  assert.equal(await p.locator("[name=message]").inputValue(), "draft");
  status = 200;
  await p.click(".submit-button");
  await p.locator(".feedback-received button:focus").waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#open:focus").waitFor();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].rating, "3");
  await p.click(".secondary-toggle");
  const downloads = [];
  p.on("download", (d) => downloads.push(d));
  await p.click(".participant-export-option .read-button");
  await p.locator(".save-feedback").waitFor();
  assert.equal((await p.locator(".save-feedback").innerText()).trim(), "下载已开始。");
  assert.equal(await p.locator("#notice").textContent(), "");
  assert.equal(exports[0].key, "offline-fixture-only");
  for (let i = 0; i < 25 && downloads.length < 2; i++) await p.waitForTimeout(40);
  assert.equal(downloads.length, 2);
  for (const d of downloads) {
    const text = fs.readFileSync(await d.path(), "utf8");
    assert(text.includes("https://test.example/traces/001"));
    assert(text.includes("投稿测试"));
    assert(!text.includes("EXCLUDED") && !text.includes("draft"));
    if (d.suggestedFilename().endsWith(".json"))
      assert.deepEqual(Object.keys(JSON.parse(text)), [
        "userCode",
        "browsingData",
        "readingTime",
        "witnesses",
      ]);
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS: rating keyboard, invalid email, retained draft on 400, focus after failed and successful submission, Escape restores focus, JSON/Markdown exports preserve four fields and exclude feedback or private metadata.",
  );
} finally {
  await b.close();
}
