import assert from "node:assert/strict";

// Increment whenever two runs can no longer be compared using the same metric.
export const measurementVersion = 3;

// The preload must be reusable by the picture element in the same document.
// Only apply the host's actual image rules. Keep HTML and API stubs uncached.
export function readerCacheRules(headers) {
  return ["/media/reader/", "/period-images/reader/"].map(prefix => {
    const rule = headers.find(item => item.source === prefix + ":path*");
    const value = rule?.headers.find(h => h.key.toLowerCase() === "cache-control")?.value;
    assert.ok(value, "Missing reader cache rule for " + prefix);
    return { prefix, value };
  });
}

export function responseCache(path, rules) {
  return rules.find(rule => path.startsWith(rule.prefix))?.value ?? "no-store";
}

// Accept a saved sample as well as live observations. Old samples retain only
// the path of the cover, while live measurements can match its full URL.
export function coverTiming({ cover, metrics, render, lcps }) {
  const { frame } = cover;
  const { scroll } = metrics;
  assert.ok(Number.isFinite(frame) && frame > 0 && frame < scroll, "Invalid cover frame");
  let paint = 0;
  for (const { url, t } of [...render, ...lcps]) {
    if (!url || !Number.isFinite(t) || t <= paint || t >= scroll) continue;
    if (cover.url ? url === cover.url : new URL(url, "http://localhost").pathname === cover.path) {
      paint = t;
    }
  }
  // A paint may be behind the clock. Conversely decode + requestAnimationFrame
  // may run before the image is painted. Both bounds have to be satisfied.
  return {
    visible: Math.round(Math.max(frame, paint)),
    basis: paint ? "decoded unobstructed frame and matching paint" : "decoded unobstructed frame estimate",
  };
}

export function checkTraffic({ blocked, errors, responseErrors }) {
  assert.deepEqual(blocked, [], "Blocked external traffic would undercount the page");
  assert.deepEqual(errors, [], "Browser errors invalidate this sample");
  assert.deepEqual(responseErrors, [], "HTTP errors invalidate this sample");
}

export function checkBaseline(base, current) {
  assert.equal(base?.measurementVersion, measurementVersion, "Rerun the baseline with the current measurement version");
  for (const key of ["browser", "version", "saveData", "network", "profiles", "count", "imageCache"]) {
    assert.deepEqual(base[key], current[key], "Inconsistent baseline " + key);
  }
  const { profiles, count } = current;
  assert.equal(base.measurements.length, profiles.length * count, "Incomplete baseline sample count");
  for (const { device } of profiles) {
    for (let index = 1; index <= count; index++) {
      const rows = base.measurements.filter(row => row.device === device && row.index === index);
      assert.equal(rows.length, 1, "Missing or duplicated baseline sample: " + device + " " + index);
      checkTraffic(rows[0]);
    }
  }
}

export function checkImagePairs(pairs) {
  for (const { device, index, cover, first, next } of pairs) {
    assert.ok(cover.sameSource && first.sameSource && next.sameSource,
      "Unpaired cover or gallery images: " + device + " " + index + ". No delta calculated.");
  }
}
