// Run the published interface and progress handler against isolated browser and storage profiles.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { fakeBlob } from "./feedback-fixture.mjs";
import { serve } from "./serve-build.mjs";

const { default: progress } = await import("../api/progress.ts");
const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const errors = [];
const writes = [];
const witness = "Do not merge this contribution";
let exportsRequested = 0;
const passSelector = ".passport-dialog:not(.contribution-dialog)";

async function reader(locale, width) {
  const page = await browser.newPage({
    viewport: { width, height: 724 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
    acceptDownloads: true,
  });
  page.setDefaultTimeout(9000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((language) => {
    localStorage.setItem("trace-archive-locale-v1", language);
    localStorage.setItem("trace-archive-passport-seen-v1", "yes");
  }, locale);
  await page.context().routeWebSocket("**/*", (socket) => socket.close());
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/api/progress" && request.method() === "POST") {
      const body = request.postDataJSON();
      if (body.action !== "read") writes.push(body);
      const response = {
        setHeader() {
          return this;
        },
        status(code) {
          this.code = code;
          return this;
        },
        send(raw) {
          this.json = JSON.parse(raw);
        },
      };
      await progress({ method: "POST", headers: request.headers(), body }, response);
      return route.fulfill({ status: response.code, json: response.json });
    }
    if (url.pathname === "/api/participant-export") {
      exportsRequested++;
      return route.fulfill({ json: { records: [{ id: "fixture", message: witness }] } });
    }
    if (request.method() !== "GET" && request.method() !== "HEAD") {
      errors.push("Unexpected write to " + url.pathname);
      return route.abort();
    }
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ json: { traces: [], items: [], events: [] } });
    return route.continue();
  });
  await page.goto(origin);
  await page.locator(".archive-shell.is-ready").waitFor();
  return page;
}

function local(page) {
  return page.evaluate(() => {
    const key = localStorage.getItem("trace-archive-passport-v1");
    const record = JSON.parse(localStorage.getItem("trace-archive-personal-v3:" + key));
    return { key, ids: record.browsingData.ids, times: record.readingTime };
  });
}

const cloud = (key) => JSON.parse(fakeBlob.data.get("progress/" + key + ".json").body);
const saved = (page) =>
  page.waitForResponse(
    (r) => r.url() === origin + "/api/progress" && r.ok() && r.request().postDataJSON().action !== "read",
  );

async function readOne(page, except) {
  const link = page.locator(".trace-card .open-button");
  if ((await link.getAttribute("href")) === except)
    await page.locator(".encounter-section > .draw-button").click();
  const href = await link.getAttribute("href");
  assert.notEqual(href, except);
  // Exercise the actual read action without opening a third-party page.
  await link.evaluate((el) => el.addEventListener("click", (e) => e.preventDefault(), { once: true }));
  await link.press("Enter");
  await Promise.all([saved(page), page.locator(".progress-section .sync-now:enabled").click()]);
  assert.equal(await page.locator(".progress-total strong").innerText(), "1");
  return href;
}

async function transfer(page, name) {
  const menu = page.locator(".reader-tools");
  if (!(await menu.locator(".reader-tools-panel").isVisible())) await menu.locator("summary").click();
  await menu.getByRole("button", { name, exact: true }).click();
  const panel = page.locator(passSelector + " .history-transfer");
  await page.locator(passSelector + " .passport-group:has(.history-transfer) summary").click();
  await panel.waitFor();
  return panel;
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent("download"), button.press("Enter")]);
  return {
    name: file.suggestedFilename(),
    mimeType: "application/octet-stream",
    buffer: await readFile(await file.path()),
  };
}

async function fits(page) {
  assert.ok(
    await page
      .locator(passSelector)
      .evaluate(
        (element) =>
          element.scrollWidth <= element.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      ),
  );
}

try {
  const [source, target] = await Promise.all([reader("zh", 390), reader("en", 320)]);
  const first = await readOne(source);
  await readOne(target, first);
  const [a, b] = await Promise.all([local(source), local(target)]);
  assert.notEqual(a.key, b.key);
  assert.notEqual(a.ids[0], b.ids[0]);
  const original = cloud(a.key);
  const sourcePanel = await transfer(source, "回执码");
  const backup = await download(source, sourcePanel.locator(".history-backup"));
  assert.ok(backup.name.endsWith(".json"));
  assert.equal(backup.buffer.includes(a.key), false);
  assert.equal(exportsRequested, 0, "Making a local backup must not request private records");
  await fits(source);
  await source.keyboard.press("Escape");

  const panel = await transfer(target, "Receipt code");
  const select = (file) => panel.locator('input[type="file"]').setInputFiles(file);
  const preview = panel.locator(".history-preview");
  const result = (kind) => panel.locator(`.history-result[data-kind="${kind}"]`);
  const beforeWrites = writes.length;
  const beforeVersion = fakeBlob.version;
  // A picker can return a valid file that the web view cannot open.
  await target.evaluate(() => {
    File.prototype.arrayBuffer = function () {
      delete File.prototype.arrayBuffer;
      return Promise.reject(new DOMException("Read failed", "NotReadableError"));
    };
  });
  await select(backup);
  await result("error").filter({ hasText: "Your history is unchanged." }).waitFor();
  assert.deepEqual(await local(target), b);
  await select({ ...backup, buffer: Buffer.from("{invalid") });
  await result("error").filter({ hasText: "Choose a JSON" }).waitFor();
  assert.equal(await preview.count(), 0);
  await fits(target);

  // Preview real exports from a different language without merging the private pass or contributions.
  await source.locator(".secondary-toggle").click();
  for (const type of ["txt", "md", "csv", "html", "json"]) {
    await source.locator("#participant-export-format").selectOption(type);
    const archive = await download(source, source.locator(".participant-export-option .read-button"));
    assert.ok(archive.buffer.includes(witness));
    await select(archive);
    await preview.waitFor();
    assert.ok(!(await preview.innerText()).includes(witness));
    assert.ok(!(await preview.innerText()).includes(a.key));
    await panel.locator(".history-cancel").click();
    await preview.waitFor({ state: "hidden" });
    assert.deepEqual(await local(target), b);
  }
  assert.equal(exportsRequested, 1, "All formats share the same short-lived private response");
  await target.context().setOffline(true);
  await target.waitForFunction(() => !navigator.onLine);
  await select(backup);
  await preview.waitFor();
  await fits(target);
  assert.equal(writes.length, beforeWrites);
  assert.equal(fakeBlob.version, beforeVersion);
  await panel.locator(".history-confirm").click();
  await result("success").waitFor();
  const merged = await local(target);
  assert.equal(merged.key, b.key);
  assert.deepEqual(merged.ids.slice().sort(), [...a.ids, ...b.ids].sort());
  assert.deepEqual(merged.times, { ...a.times, ...b.times });
  assert.equal(writes.length, beforeWrites, "A local import must also work offline");
  await Promise.all([saved(target), target.context().setOffline(false)]);
  assert.deepEqual(cloud(b.key).readingTime, merged.times);
  assert.equal(fakeBlob.version, beforeVersion + 1, "One merge should write one progress record");
  await select(backup);
  await result("duplicate").waitFor();
  assert.equal(await preview.count(), 0);
  assert.deepEqual(await local(target), merged);
  await fits(target);
  await target.reload();
  await target.locator(".archive-shell.is-ready").waitFor();
  await target.waitForTimeout(1500);
  assert.equal(await target.locator(".progress-total strong").innerText(), "2");
  assert.deepEqual(await local(target), merged);
  assert.deepEqual(cloud(a.key), original);
  assert.equal(writes.length, beforeWrites + 1, "Duplicate import and reload must not resubmit");
  assert.equal(fakeBlob.version, beforeVersion + 1);
  assert.ok(!JSON.stringify(writes.at(-1)).includes(a.key));
  assert.ok(!JSON.stringify(writes.at(-1)).includes(witness));
  assert.equal(exportsRequested, 1, "All formats share the same short-lived private response");
  assert.deepEqual(errors, []);
  console.log(
    "PASS history backup, five export previews, cancel, offline merge, invalid and duplicate import, isolated passes and one write",
  );
} finally {
  await browser.close();
  server.close();
}
