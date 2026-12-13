import assert from "node:assert/strict";
import test from "node:test";
import { ARCHIVE_CONFIG } from "../app/data/archive-config.ts";
import { dayLight, riverDepth } from "../app/water-light.ts";

function luminance(hex) {
  const values = hex.slice(1).match(/../g).map((byte) => {
    const c = parseInt(byte, 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * values[0] + .7152 * values[1] + .0722 * values[2];
}

test("the light moves across seven distinct dates and the small tab figures retain contrast", () => {
  const days = ARCHIVE_CONFIG.period.dates.map(dayLight);
  assert.equal(new Set(days.map((p) => p["--day-wash"])).size, 7);
  assert.deepEqual(dayLight("unknown"), days[0]);
  for (const [i, palette] of days.entries()) {
    const ratio = (luminance("#fffefa") + .05) / (luminance(palette["--day-ink"]) + .05);
    assert.ok(ratio >= 7);
    assert.ok(Math.abs(parseFloat(palette["--day-axis"]) - (i + .5) * 100 / days.length) < .01);
  }
});

const traces = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, sourceId: "post-" + (i + 1) }));
const depth = (...keys) => riverDepth(traces, new Set(keys));

test("draws, unknown records, media and alternate identifiers cannot inflate the river", () => {
  assert.equal(depth("event-1", "audio-2", "film-main", "image-post-1", "trace-unknown"), 0);
  const first = depth("trace-post-1");
  assert.ok(first > 0);
  assert.equal(first, depth("trace-post-1", "trace-1", "post-1", "1"));
  assert.equal(first, riverDepth([...traces, traces[0]], new Set(["post-1"])));
  assert.equal(first, depth("trace-3"));
  assert.equal(first, riverDepth([{ id: 12, sourceId: "" }], new Set(["trace-12"])));
});

test("multiple distinct openings deepen the water with a fixed upper bound", () => {
  let previous = 0;
  const read = new Set();
  for (const trace of traces) {
    read.add("trace-" + trace.sourceId);
    const actual = riverDepth(traces, read);
    assert.ok(actual <= 1 && (previous < 1 ? actual > previous : actual === 1));
    previous = actual;
  }
  assert.equal(previous, 1);
});
