import assert from "node:assert/strict";
import test from "node:test";
import { checkProfile } from "../scripts/check-delivery.mjs";

test("a slow or incomplete report cannot silently pass the reader performance check", () => {
  const valid = { initialBytes: 536000, initialImageCount: 3, coverVisible: 2350, changeToVisible: 579, clsOverall: 0 };
  checkProfile("phone", valid);
  for (const name in valid) for (const invalid of [undefined, NaN, -1, 999999]) {
    assert.throws(() => checkProfile("phone", {...valid, [name]: invalid}), new RegExp(name));
  }
});

test("a delayed opening cannot be hidden behind fast script timings", () => {
  const report = { initialBytes: 510000, initialImageCount: 3, coverVisible: 2800, changeToVisible: 490, clsOverall: 0 };
  checkProfile("mobile", report);
  assert.throws(() => checkProfile("mobile", { ...report, coverVisible: 2801 }), /coverVisible/);
});
