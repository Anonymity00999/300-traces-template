import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";
import { admin, submit, key, fakeBlob } from "./feedback-fixture.mjs";

const { default: progress } = await import("../api/progress.ts");
const { default: contributions } = await import("../api/references.ts");
const { server, origin } = await serve(process.argv[2] || "dist");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const errors = [];
let interrupt = false;
const guestRequests = [];
const contact = "sooongather@outlook.com";
const entries = (prefix) => [...fakeBlob.data.keys()].filter((path) => path.startsWith(prefix));
const capture = async (page, name) => {
  if (process.env.MAILBOX_QA_DIR)
    await page.screenshot({ path: join(process.env.MAILBOX_QA_DIR, name + ".png") });
};

// All requests, including the management UI, are confined to the local build.
// Run the shipped HTTP handlers against the same isolated Blob fixture as the unit tests.
async function tab(width, locale = "zh") {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    hasTouch: width < 600,
    isMobile: width < 600,
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  // Some older mobile WebViews offer getRandomValues but not randomUUID.
  if (width === 320)
    await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((lang) => localStorage.setItem("trace-archive-locale-v1", lang), locale);
  await page.context().route("**/*", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.origin !== origin) return route.abort();
    if (!u.pathname.startsWith("/api/")) return route.continue();
    const handler = {
      "/api/guestbook": submit,
      "/api/admin": admin,
      "/api/review": admin,
      "/api/progress": progress,
      "/api/contributions": contributions,
    }[u.pathname];
    if (!handler) return route.fulfill({ json: { traces: [], events: [], items: [] } });
    const query = Object.fromEntries(u.searchParams);
    if (["/api/contributions", "/api/review"].includes(u.pathname)) query.contributions = "1";
    const headers = req.headers();
    const res = {
      status(value) {
        this.code = value;
        return this;
      },
      setHeader(name, value) {
        this[name] = value;
        return this;
      },
      send(raw) {
        this.data = JSON.parse(raw);
      },
    };
    try {
      const body = req.postData() ? req.postDataJSON() : {};
      if (handler === submit) guestRequests.push(body);
      await handler({ method: req.method(), headers, query, body }, res);
      if (handler === submit && interrupt) {
        // Lose the confirmation after the server has committed the letter.
        return route.abort();
      }
      return route.fulfill({ status: res.code, json: res.data });
    } catch (err) {
      errors.push(err.message);
      return route.abort();
    }
  });
  return page;
}
const home = async (page) => {
  await page.goto(origin);
  await page.locator(".archive-shell.is-ready").waitFor();
};
const menu = async (page, name) => {
  if (!(await page.locator(".reader-tools-panel").isVisible()))
    await page.locator(".reader-tools summary").click();
  await page.locator(".reader-tools-panel").getByRole("button", { name, exact: true }).click();
};
const pass = ".passport-dialog:not(.contribution-dialog)";
const passKey = "trace-archive-passport-v1";
const restore = async (page, value) => {
  await menu(page, "Receipt code");
  await page.locator(pass + " .passport-recovery summary").click();
  await page.locator(pass + " .passport-recovery input[type=password]").fill(value);
  await page.locator(pass + " .passport-recovery input[type=password]").press("Enter");
  await page.locator(pass).waitFor({ state: "hidden" });
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), passKey), value);
};
const send = async (page, message) => {
  await page.locator('.feedback-dialog [data-star="5"]').click();
  await page.locator(".feedback-dialog textarea").fill(message);
  await page.locator('.feedback-dialog input[type="email"]').fill("visitor@example.invalid");
  await page.locator('.feedback-dialog button[type="submit"]').click();
};
const assertFits = async (page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
};
try {
  const [reader, other, manager] = await Promise.all([tab(390), tab(320, "en"), tab(1200)]);
  await Promise.all([home(reader), home(other), manager.goto(origin + "/review/index.html#feedback")]);
  await menu(reader, "反馈");
  const email = reader.locator(".feedback-mail a");
  assert.equal(await email.getAttribute("href"), "mailto:" + contact);
  assert.equal(await email.innerText(), contact);
  assert.equal(await reader.locator(".letter-progress[open]").count(), 0);
  const msg = "海浪声让我停下来，把那周读完了。";
  await send(reader, msg);
  const mark = reader.locator(".feedback-received .delivery-details time");
  await mark.waitFor();
  const receivedAt = await mark.getAttribute("datetime");
  const id = entries("feedback/")[0].slice("feedback/".length, -5);
  const code = id.slice(-8).toUpperCase();
  assert.equal(await reader.locator(".feedback-received bdi").count(), 0);
  assert.match(await reader.locator(".feedback-received h2").innerText(), /已收到反馈/);
  assert.equal(await reader.locator(".letter-progress[open]").count(), 0);
  assert.equal(await email.getAttribute("href"), "mailto:" + contact);
  assert.equal(guestRequests.length, 1);
  const lookup = await reader.evaluate(k => localStorage.getItem(k), passKey);
  assert.equal(guestRequests[0].participantKey, lookup);
  assert.equal("receiptKey" in guestRequests[0], false);
  assert.ok(!(await reader.locator(".feedback-dialog").innerHTML()).includes(lookup));
  await reader.locator(".feedback-received .receipt-copy button").click();
  await reader.locator(".receipt-copy").getByText(/已复制/).waitFor();
  assert.equal(await reader.evaluate(() => navigator.clipboard.readText()), lookup);
  await assertFits(reader);
  await capture(reader, "receipt");
  await reader.keyboard.press("Escape");
  await reader.reload();
  await reader.locator(".archive-shell.is-ready").waitFor();
  assert.equal(await reader.locator(".delivery-badge").textContent(), "✓");
  await menu(reader, "反馈");
  assert.equal(await reader.locator(".delivery-history time").getAttribute("datetime"), receivedAt);
  assert.doesNotMatch(
    await reader.evaluate(() => JSON.stringify(localStorage)),
    /visitor@example|海浪声让我/,
  );
  const panel = reader.locator(".letter-progress");
  assert.equal(guestRequests.length, 1, "no automatic request when the dialog reopens");
  assert.equal(await panel.locator("input,code").count(), 0);
  assert.ok(!(await panel.innerHTML()).includes(lookup));
  await panel.locator("summary").click();
  await panel.locator('[data-state="received"]').waitFor();
  assert.deepEqual(guestRequests.at(-2), { action: "letters", participantKey: lookup });
  assert.deepEqual(guestRequests.at(-1), { action: "status", participantKey: lookup, id });
  assert.ok(!(await panel.innerText()).includes(code));
  await assertFits(reader);
  await reader.keyboard.press("Escape");
  assert.equal(entries("progress/").length, 1, "Feedback also registers a code before any reading");

  const unlock = async (value) => {
    await manager.locator("#review-key").fill(value);
    await manager.locator(".review-unlock button").click();
  };
  await unlock("incorrect");
  await manager.locator('[role="alert"]').waitFor();
  assert.equal(await manager.locator(".inbox-item").count(), 0);
  await unlock(key);
  const item = manager.locator(".inbox-item");
  await item.waitFor();
  await manager.locator(".inbox-search input").fill(code);
  assert.equal(await item.locator("h2 bdi").textContent(), code);
  assert.equal(await item.locator(".inbox-message").textContent(), msg);
  await assertFits(manager);
  await capture(manager, "inbox");
  for (const status of ["read", "handled"]) {
    await item.locator('button[data-status="' + status + '"]').click();
    await manager.locator('.inbox-item[data-state="' + status + '"]').waitFor();
  }
  await manager.setViewportSize({ width: 320, height: 640 });
  await assertFits(manager);
  await manager.reload();
  await unlock(key);
  await manager.locator('.inbox-item[data-state="handled"]').waitFor();
  await menu(other, "Feedback");
  assert.equal(await other.locator(".feedback-mail a").getAttribute("href"), "mailto:" + contact);
  assert.equal(await other.locator(".delivery-history").count(), 0);
  await other.locator(".letter-progress summary").click();
  await other.getByText("We couldn’t find messages for this receipt code.").waitFor();
  assert.equal(await other.locator(".letter-state").count(), 0);
  assert.ok(!(await other.evaluate(() => JSON.stringify(localStorage))).includes(lookup));
  await other.keyboard.press("Escape");
  await menu(reader, "反馈");
  await panel.locator("summary").click();
  await panel.locator('[data-state="handled"]').waitFor();
  assert.ok(!(await panel.innerHTML()).includes(lookup));
  assert.ok(!(await panel.innerText()).includes(msg));
  const update = "We went to the cinema together.";
  await panel.locator("textarea").fill(update);
  interrupt = true;
  await panel.locator('button[type="submit"]').click();
  await panel.locator('[role="alert"]').waitFor();
  assert.equal(await panel.locator("textarea").inputValue(), update);
  interrupt = false;
  await panel.locator('button[type="submit"]').click();
  await panel.locator('[data-state="received"]').waitFor();
  assert.equal(await panel.locator("textarea").inputValue(), "");
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert.doesNotMatch(
    await reader.evaluate(() => JSON.stringify(localStorage)),
    /visitor@example|海浪声让我|cinema together/,
  );
  await assertFits(reader);
  await capture(reader, "followup");
  await reader.keyboard.press("Escape");
  await manager.reload();
  await unlock(key);
  await manager.locator('.inbox-item[data-state="received"]').waitFor();
  assert.deepEqual(await item.locator(".inbox-message").allTextContents(), [msg, update]);
  await manager.locator(".inbox-search input").fill(update);
  assert.equal(await item.count(), 1);
  await manager.locator(".review-lock").click();
  assert.equal(await manager.locator("#review-key").inputValue(), "");
  assert.ok(!(await manager.locator("body").textContent()).includes(msg));

  interrupt = true;
  await menu(other, "Feedback");
  await send(other, "A second letter");
  await other.getByRole("heading", { name: "Feedback pending" }).waitFor();
  assert.equal(await other.locator(".feedback-received bdi").count(), 0);
  assert.equal(entries("feedback/").length, 2);
  interrupt = false;
  await other.evaluate(() => window.dispatchEvent(new Event("online")));
  await other.getByRole("heading", { name: "Feedback received" }).waitFor();
  await other.locator(".feedback-received time").waitFor();
  const otherCode = await other.evaluate(k => localStorage.getItem(k), passKey);
  assert.notEqual(otherCode, lookup);
  assert.equal(entries("feedback/").length, 2, "Retry must not duplicate the letter");
  await assertFits(other);
  await other.keyboard.press("Escape");

  await menu(reader, "回执码");
  const codeA = await reader.locator(pass + " code").textContent();
  await reader.locator(pass + " .passport-code-row .read-button").click();
  await reader.locator(pass + ' > .dialog-feedback[role="status"]').waitFor();
  assert.equal(await reader.evaluate(() => navigator.clipboard.readText()), codeA);
  assert.ok(entries("progress/").includes("progress/" + codeA + ".json"));
  await reader.keyboard.press("Escape");
  assert.equal(codeA, lookup);
  await restore(other, codeA);
  await menu(other, "Feedback");
  assert.equal(await other.locator(".delivery-history").count(), 0);
  const restored = other.locator(".letter-progress");
  await restored.locator("summary").click();
  await restored.locator('[data-state="received"]').waitFor();
  assert.deepEqual(guestRequests.at(-1), { action: "status", participantKey: lookup, id });
  assert.ok(!(await restored.innerText()).includes(msg));
  assert.ok(!(await restored.innerText()).includes("A second letter"));
  await restored.locator("textarea").fill("Continuing on another device");
  await restored.locator("button[type=submit]").click();
  await restored.getByText(/Updates: 2/).waitFor();
  assert.equal(guestRequests.at(-1).id, id);
  assert.equal(guestRequests.at(-1).participantKey, lookup);
  assert.equal(await restored.locator(".letter-link").count(), 0);
  await other.keyboard.press("Escape");
  const before = fakeBlob.version;
  await other.reload();
  await other.locator(".archive-shell.is-ready").waitFor();
  await other.waitForTimeout(1450);
  assert.equal(fakeBlob.version, before, "Reloading unchanged progress must not write");
  await menu(other, "Contribute");
  await other.locator("#contribution-url").fill("https://example.org/week");
  await other.locator(".contribution-dialog [type=submit]").click();
  const stamp = await other.locator(".contribution-receipt time").first().getAttribute("datetime");
  await other.locator(".contribution-receipt .receipt-copy button").click();
  await other.locator(".receipt-copy").getByText(/Copied/).waitFor();
  assert.equal(await other.evaluate(() => navigator.clipboard.readText()), lookup);
  await other.keyboard.press("Escape");
  await menu(reader, "投稿");
  await reader.locator(".contribution-progress summary").click();
  await reader.locator('.contribution-progress [data-state="pending"]').waitFor();
  assert.equal(await reader.locator(".contribution-progress time").getAttribute("datetime"), stamp);
  assert.equal(await reader.locator(".contribution-progress bdi").count(), 0);
  await assertFits(reader);
  await capture(reader, "contribution-progress");

  // Use the actual HTTP handlers and moderation screen. No private ticket,
  // chat message or feedback may double as a public screening note.
  await reader.keyboard.press("Escape");
  await menu(reader, "指令");
  await reader.locator(".share-film").click();
  const dialog = reader.locator(".contribution-dialog");
  assert.equal(await dialog.locator("#contribution-kind [aria-pressed=true]").getAttribute("value"), "film");
  const title = "After the Tide";
  await dialog.locator("#contribution-heading").fill(title);
  await dialog.locator("#contribution-kind button[value=story]").click();
  await dialog.locator("#contribution-url").fill("https://example.org/unfinished");
  await dialog.locator("#contribution-kind button[value=film]").click();
  assert.equal(await dialog.locator("#contribution-heading").inputValue(), title);
  await dialog.locator("button[type=submit]").click();
  await dialog.locator(".contribution-receipt .receipt-copy").waitFor();
  await reader.keyboard.press("Escape");
  await home(reader);
  await menu(reader, "投稿");
  assert.equal(await dialog.locator("#contribution-url").inputValue(), "https://example.org/unfinished");
  await reader.keyboard.press("Escape");
  assert.equal(await reader.locator("#film-notes").count(), 0);
  await manager.goto(origin + "/review/index.html");
  await unlock(key);
  const card = manager.locator(".review-card").filter({ hasText: title });
  await card.waitFor();
  assert.equal(await card.locator("select,input[type=url]").count(), 0);
  await card.locator("button[type=submit]").click();
  await manager.locator(".review-notice:not(:empty)").waitFor();
  await manager.locator(".review-filters button").nth(1).click();
  const url = await card.locator(".review-actions a").getAttribute("href");
  assert.match(url, /#film-notes$/);
  await reader.goto(origin + url);
  await reader.locator("#film-notes h3").waitFor();
  assert.equal(await reader.locator("#film-notes h3").innerText(), title);
  assert.equal(await reader.locator("#village-contributions").count(), 0);
  assert.ok(!(await reader.locator("#film-notes").innerText()).includes(msg));
  await card.locator(".review-actions button[type=button]").click();
  await card.waitFor({ state: "detached" });
  await home(reader);
  await menu(reader, "投稿");
  await reader.locator(".contribution-progress summary").click();
  await reader.locator('.contribution-progress [data-state="not-used"]').waitFor();
  assert.equal(await reader.locator("#film-notes").count(), 0);
  await reader.keyboard.press("Escape");
  console.log("PASS: film draft isolation, moderation, publication, withdrawal, private receipt");

  // If confirmation arrives after switching passes, credit only the original sender.
  const delayed = await tab(390, "en");
  await home(delayed);
  const original = await delayed.evaluate((k) => localStorage.getItem(k), passKey);
  assert.ok(original && original !== codeA);
  interrupt = true;
  await menu(delayed, "Feedback");
  await send(delayed, "A delayed confirmation");
  await delayed.getByRole("heading", { name: "Feedback pending" }).waitFor();
  await delayed.keyboard.press("Escape");
  await restore(delayed, codeA);
  interrupt = false;
  await delayed.evaluate(() => window.dispatchEvent(new Event("online")));
  await delayed.waitForFunction(
    (owner) => JSON.parse(localStorage.getItem("300-traces-recent-feedback-v2:" + owner) || "null")?.state === "sent",
    original,
  );
  await menu(delayed, "Feedback");
  assert.equal(await delayed.locator(".delivery-history,.letter-state").count(), 0);
  assert.equal(guestRequests.at(-1).participantKey, original);
  await delayed.keyboard.press("Escape");
  await menu(delayed,"Receipt code");
  await delayed.locator(pass+" .letter-progress summary").click();
  await delayed.locator(pass+" .letter-state").waitFor();
  assert.equal(guestRequests.at(-1).id, id);
  await delayed.locator(pass+" .contribution-progress summary").click();
  await delayed.locator(pass+" .contribution-progress time").first().waitFor();
  assert.equal(await delayed.locator(pass+" code").textContent(), lookup);
  await assertFits(delayed);
  await delayed.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: automatic receipt, email, private follow-up, pass isolation, offline replay, inbox, contribution",
  );
} finally {
  await browser.close();
  server.close();
}
