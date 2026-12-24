import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { observePublicRefresh } from "../app/public-refresh.ts";
import { WATCH_ROOM_ENABLED } from "../app/watch-room-availability.ts";

test("old watch links are dormant and expose only an accessible return link", async () => {
  const src = await readFile(new URL("../src/watch-room.tsx", import.meta.url), "utf8");
  assert.equal(WATCH_ROOM_ENABLED, false);
  assert.match(src, /if \(WATCH_ROOM_ENABLED\) \{\s*mountReader\(<WatchRoom \/>\);/);
  const fallback = src.split("} else {")[1];
  assert.match(fallback, /href="\/"/);
  assert.match(fallback, /暂未开放/);
  assert.match(fallback, /lang="en"/);
  assert.doesNotMatch(fallback, /fetch|api\/|setInterval|sessionStorage|localStorage|<WatchRoom|<form/);
});

test("public snapshots refresh on a return only, never on a clock", async t => {
  const view = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const net = { onLine: true };
  for (const [key, value] of Object.entries({ window: view, document: doc, navigator: net })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  let now = 0, calls = 0;
  t.mock.method(Date, "now", () => now);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const stop = observePublicRefresh(async () => { ++calls; }, 120000);
  await settle();
  assert.equal(calls, 1);
  now = 119999;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(calls, 1);
  now = 3600000;
  await settle();
  assert.equal(calls, 1);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(calls, 1);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  view.dispatchEvent(new Event("pageshow"));
  await settle();
  assert.equal(calls, 2);
  net.onLine = false;
  view.dispatchEvent(new Event("offline"));
  doc.hidden = true;
  net.onLine = true;
  view.dispatchEvent(new Event("online"));
  assert.equal(calls, 2);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  await settle();
  assert.equal(calls, 3);
  stop();
  now *= 2;
  doc.dispatchEvent(new Event("visibilitychange"));
  view.dispatchEvent(new Event("pageshow"));
  assert.equal(calls, 3);
});
