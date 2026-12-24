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
  const sent = [],
    exportRequests = [];
  let status = 200,
    exportOffline = false;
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
      return r.fulfill({ status, json: {
        ok: status === 200,
        id: r.request().headers()["x-archive-submission-id"],
        createdAt: "2026-03-22T12:00:00.000Z",
      } });
    }
    if (u.pathname === "/api/participant-export") {
      exportRequests.push(r.request().postDataJSON());
      if (exportOffline) return r.abort("internetdisconnected");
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
  assert.equal(await p.locator("body").getAttribute("data-confirmed"), "offline-fixture-only");
  await p.keyboard.press("Escape");
  await p.locator("#open:focus").waitFor();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].rating, "3");
  const pass = "offline-fixture-only";
  await p.evaluate((userCode) => {
    const local = { id: "local", path: "/api/references", userCode, recordKind: "witness" };
    localStorage.setItem(
      "trace-archive-submission-history-v1",
      JSON.stringify([
        { ...local, record: { title: "本机投稿", contact: "EXCLUDED" } },
        { ...local, id: "other", userCode: "different-pass", record: { title: "EXCLUDED" } },
        { ...local, id: "feedback", recordKind: "feedback", record: { message: "EXCLUDED" } },
      ]),
    );
  }, pass);
  const downloads = [];
  p.on("download", (d) => downloads.push(d));
  await p.click(".secondary-toggle");
  const format = p.locator("#participant-export-format");
  const button = p.locator(".participant-export-option .read-button");
  const receipt = p.locator(".participant-export-option .save-feedback");
  assert.equal(await format.inputValue(), "");
  assert(await button.isDisabled());
  assert.equal(exportRequests.length, 0);
  assert.equal(downloads.length, 0);

  async function download(extension) {
    const previous = downloads.length;
    await format.selectOption(extension);
    assert.equal(exportRequests.length, previous ? 1 : 0);
    const [d] = await Promise.all([p.waitForEvent("download"), button.click()]);
    await receipt.waitFor();
    assert.equal(await p.locator("#notice").textContent(), "");
    assert.equal(exportRequests.length, exportOffline ? 2 : 1);
    assert.deepEqual(exportRequests.at(-1), { key: pass });
    assert(d.suggestedFilename().endsWith("." + extension));
    const text = fs.readFileSync(await d.path(), "utf8");
    assert.equal(downloads.length, previous + 1);
    assert(text.includes(pass));
    assert.ok(text.lastIndexOf("sooongather@outlook.com") > text.lastIndexOf("以斯帖的晨祷"));
    assert.ok(text.lastIndexOf("以斯帖的晨祷") > text.indexOf("本机投稿"));
    assert(text.includes("https://test.example/traces/001"));
    assert(text.includes("世界水日把水与性别平等联系起来"));
    assert(text.includes("https://www.un.org/en/node/240876"));
    assert(text.includes("2026-03-22T03:00:00.000Z") && text.includes("2026-03-22T08:00:00.000Z"));
    if (extension === "json") {
      const events = JSON.parse(text).browsingData.filter(item => item.kind === "event");
      assert.deepEqual(events.map(item => item.id), ["world-water-day-2026-03-22"]);
      assert.equal(events[0].titleEn, "World Water Day links water with gender equality");
    }
    assert(text.includes("本机投稿"));
    assert(!text.includes("EXCLUDED") && !text.includes("draft"));
    return text;
  }
  const formats = ["txt", "html", "csv", "md", "json"];
  for (const extension of formats) {
    const text = await download(extension);
    assert.equal((await receipt.innerText()).trim(), "下载已开始。");
    assert(text.includes("投稿测试"));
    if (extension === "json")
      assert.deepEqual(Object.keys(JSON.parse(text)), [
        "userCode",
        "browsingData",
        "readingTime",
        "witnesses",
        "activities",
        "source",
      ]);
  }
  assert.equal(await p.locator(".include-earlier input").count(), 0);
  await p.evaluate(() => {
    const key = "trace-archive-submission-history-v1";
    const records = JSON.parse(localStorage.getItem(key));
    records[0].id = "offline-revision";
    localStorage.setItem(key, JSON.stringify(records));
  });
  exportOffline = true;
  const offline = await download("txt");
  assert(!offline.includes("投稿测试"));
  assert(offline.includes("已保留本机记录，部分投稿可能缺失。"));
  assert.match(await receipt.innerText(), /已开始下载本机记录/);
  assert.equal(downloads.length, formats.length + 1);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: rating keyboard, invalid email, retained draft on 400, focus after submission, Escape restores focus, one download per chosen format, private fields excluded, offline fallback, five formats share one retrieval, activity and credit footer.",
  );
} finally {
  await b.close();
}
