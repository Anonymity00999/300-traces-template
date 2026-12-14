import test from "node:test";
import assert from "node:assert/strict";
import { earned, full } from "../app/completion.ts";

const state = (article, link, openings = {}, total = 7) => ({
  openings,
  groups: [
    { key: "article", read: article, total },
    { key: "link", read: link, total: 12 },
    { key: "event", read: 0, total: 0 },
  ],
});
const post = { article: "trace-7" };
const both = { ...post, link: "link-12" };

test("use exact positive totals and never round up a near-complete group", () => {
  assert.equal(full({ read: 0, total: 0 }), false);
  assert.equal(full({ read: 2999, total: 3000 }), false);
  assert.equal(full({ read: 7, total: 7 }), true);
  assert.deepEqual(earned(state(6, 7), state(7, 7, post)), ["article"]);
  assert.deepEqual(earned(state(7, 11, post), state(7, 12, both)), [
    "link",
    "all",
  ]);
  assert.deepEqual(earned(state(6, 11), state(7, 12, both)), [
    "article",
    "link",
    "all",
  ]);
});
test("initial history, changes from other tabs and re-opening a source stay quiet", () => {
  assert.deepEqual(earned(state(0, 0), state(7, 12)), []);
  assert.deepEqual(earned(state(6, 12, post), state(7, 12, post)), []);
  assert.deepEqual(earned(state(7, 12, both), state(7, 12, { ...both })), []);
  assert.deepEqual(earned(state(6, 10), state(7, 11, { link: "link-11" })), []);
  assert.deepEqual(earned(state(7, 12, both), state(7, 12)), []);
});
test("catalogue updates are silent, a newly opened addition can complete the group again", () => {
  assert.deepEqual(earned(state(7, 12, both, 8), state(7, 12, both)), []);
  assert.deepEqual(
    earned(
      state(7, 12, both, 8),
      state(8, 12, { ...both, article: "trace-8" }, 8),
    ),
    ["article", "all"],
  );
});
