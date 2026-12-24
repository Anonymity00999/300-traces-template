import test from "node:test";
import assert from "node:assert/strict";
import {
  readerCacheRules, responseCache, checkBaseline, checkImagePairs, checkTraffic, coverTiming, measurementVersion,
} from "../scripts/reader-measurement.mjs";

const url = "http://127.0.0.1:42100/media/reader/sea.webp";
const sample = {
  cover: { url, frame: 1200 }, metrics: { scroll: 2000 },
  render: [{ url, t: 1100 }], lcps: [],
};

test("the clock and a later cover paint both constrain the first visible frame", () => {
  assert.equal(coverTiming(sample).visible, 1200);
  const later = { ...sample, render: [{ url, t: 1310 }], lcps: [{ url, t: 1450 }] };
  assert.equal(coverTiming(later).visible, 1450);
  const saved = { ...later, cover: { path: "/media/reader/sea.webp", frame: 1200 } };
  assert.deepEqual(coverTiming(saved), coverTiming(later));
  assert.equal(coverTiming({ ...later, lcps: [] }).visible, 1310);
});

test("exclude other images, missing URLs and paints at or after scroll", () => {
  const render = [{ url: url + "?other", t: 1234 }, { url: "", t: 1555 }];
  const lcps = [{ url, t: 2000 }, { url, t: 2001 }, { url, t: NaN }];
  const timing = coverTiming({ ...sample, render, lcps });
  assert.equal(timing.visible, 1200);
  assert.match(timing.basis, /estimate/);
});

const clean = { blocked: [], errors: [], responseErrors: [] };
const settings = {
  measurementVersion, browser: "chrome", version: "126.0", count: 2, saveData: false,
  network: { latency: 150 }, profiles: [{ device: "mobile", width: 390, dpr: 2 }],
};
const baseline = {
  ...settings,
  measurements: [1, 2].map(index => ({ ...clean, device: "mobile", index })),
};

test("comparisons require the same method, browser, network and devices", () => {
  checkBaseline(baseline, settings);
  for (const mismatch of [
    { measurementVersion: undefined }, { measurementVersion: 1 }, { measurementVersion: 2 },
    { imageCache: [] },
    { browser: "chromium" }, { version: "127.0" }, { network: { latency: 400 } },
    { profiles: [{ device: "mobile", width: 390, dpr: 3 }] }, { saveData: true }, { count: 3 },
  ]) assert.throws(() => checkBaseline({ ...baseline, ...mismatch }, settings));
});

test("reject truncated and duplicated samples even if count is unchanged", () => {
  const row = baseline.measurements[0];
  for (const measurements of [[row], [row, row]]) {
    assert.throws(() => checkBaseline({ ...baseline, measurements }, settings), /sample/);
  }
});

test("blocked external requests invalidate live and saved samples", () => {
  const blocked = ["https://example.org"];
  assert.throws(() => checkTraffic({ ...clean, blocked }), /external/);
  const [first, second] = baseline.measurements;
  assert.throws(() => checkBaseline({ ...baseline, measurements: [first, { ...second, blocked }] }, settings), /external/);
});

test("a different cover or either gallery draw prevents aggregate deltas", () => {
  const same = { sameSource: true };
  const pair = { device: "mobile", index: 1, cover: same, first: same, next: same };
  checkImagePairs([pair]);
  for (const field of ["cover", "first", "next"]) {
    assert.throws(() => checkImagePairs([pair, { ...pair, [field]: { sameSource: false } }]), /Unpaired/);
  }
});

test("the cold reader uses configured image headers and keeps private responses uncached", () => {
  const rules = readerCacheRules(["/media/reader/", "/period-images/reader/"].map((prefix, n) => ({
    source: prefix + ":path*", headers: [{key: "Cache-Control", value: "public, max-age=" + (n + 1)}],
  })));
  assert.equal(responseCache("/media/reader/cover.webp", rules), "public, max-age=1");
  assert.equal(responseCache("/period-images/reader/photo.webp", rules), "public, max-age=2");
  for (const path of ["/", "/reader-sw.js", "/api/reader/items", "/period-images/sample.jpg"])
    assert.equal(responseCache(path, rules), "no-store");
  assert.equal(responseCache("/media/reader/cover.webp", []), "no-store");
  assert.throws(() => readerCacheRules([]), /Missing reader cache rule/);
});
