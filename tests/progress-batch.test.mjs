import assert from "node:assert/strict";
import test from "node:test";
import {
  BATCH_MS,
  EXIT_BYTES,
  dataFor,
  exitData,
  missingProgress,
  payloadBytes,
} from "../app/progress-batch.ts";

const first = "2026-03-16T11:00:00.000Z";
const reset = "2026-03-17T11:00:00.000Z";
const last = "2026-03-18T11:00:00.000Z";
const opened = (at = first) => ({ firstOpenedAt: first, lastOpenedAt: at });
const snapshot = (ids, at = first) => ({
  ids,
  periodArticleIds: [],
  periodImageIds: [],
  readingTime: Object.fromEntries(ids.map((id) => [id, opened(at)])),
});
const key = "batch-fixture-example";

test("a newer repeat stays dirty until both timestamps are confirmed", () => {
  assert.equal(BATCH_MS, 300000);
  const cloud = snapshot(["trace-one"]);
  const local = snapshot(["trace-one"], last);
  assert.ok(missingProgress(local, cloud));
  assert.ok(!missingProgress(cloud, local));
  assert.deepEqual(dataFor(local).readingTime["trace-one"], opened(last));
  assert.deepEqual(exitData(key, local, cloud).readingTime["trace-one"], opened(last));
});

test("scratch reveals after a reset and deliberate imports survive coalescing", () => {
  const cloud = { ...snapshot(["film-film-one"]), scratchResetAt: reset };
  const local = { ...snapshot(cloud.ids, last), scratchResetAt: reset };
  assert.ok(missingProgress(local, cloud));
  const seen = { ...cloud, periodImageIds: ["first-picture"] };
  assert.ok(!missingProgress(seen, cloud));
  assert.ok(missingProgress(seen, cloud, true));
  const later = snapshot(["trace-one"], last);
  assert.ok(missingProgress(later, undefined, true));
});

test("large exit deltas preserve new IDs, honour in-flight bytes and leave local data intact", () => {
  const ids = Array.from(
    { length: 1000 },
    (_, i) => "event-" + String(i).padStart(80, "0"),
  );
  const saved = snapshot(ids);
  const next = snapshot([...ids, "image-last"]);
  assert.ok(payloadBytes(key, dataFor(next)) > EXIT_BYTES);
  const prior = 28 * 1024;
  const delta = exitData(key, next, saved, prior);
  assert.ok(payloadBytes(key, delta) + prior <= EXIT_BYTES);
  assert.deepEqual(delta.browsingData.ids, ["image-last"]);
  assert.deepEqual(delta.readingTime, { "image-last": opened() });
  const chunk = exitData(key, next, undefined, prior);
  assert.ok(chunk.browsingData.ids.length > 0);
  assert.ok(payloadBytes(key, chunk) + prior <= EXIT_BYTES);
  assert.equal(next.ids.length, 1001);
  assert.ok(missingProgress(next, snapshot(chunk.browsingData.ids)));
});
