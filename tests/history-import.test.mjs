import test from "node:test";
import assert from "node:assert/strict";
import { historyBackup, previewHistory } from "../app/history-import.ts";
import { personalExport, personalExportFile } from "../app/participant-data.ts";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { RETIRED_EVENTS } from "../app/data/retired-events.ts";
import { revealedScratchFilm } from "../app/data/scratch-films.ts";

const now = "2026-03-18T02:00:00.000Z";
const early = "2026-03-16T02:00:00.000Z";
const late = "2026-03-20T02:00:00.000Z";
const time = (firstOpenedAt = now, lastOpenedAt = firstOpenedAt) => ({ firstOpenedAt, lastOpenedAt });
const [image, passive] = PERIOD_IMAGES.filter((item) => item.status === "approved").map((item) => item.id);
const audio = PERIOD_AUDIO.find((item) => item.status === "approved").id;
const retired = RETIRED_EVENTS[0].id;
const empty = {
  readIds: [],
  periodArticleReadIds: [],
  periodImageReadIds: [],
  readingTime: {},
  allTraces: [
    { id: 1, sourceId: "abc" },
    { id: 2, sourceId: "def" },
  ],
  publicEventEntries: [{ id: "eventB" }],
  relatedLinks: [{ id: "one" }],
  passport: "PRIVATE-PASS",
  witnesses: [{ id: "PRIVATE-WITNESS" }],
};
const local = {
  ...empty,
  readIds: [
    "trace-abc",
    "image-" + image,
    "event-eventB",
    "audio-" + audio,
    "link-one",
    "film-main",
    "film-film-two",
    "film-film-one",
  ],
  periodImageReadIds: [passive, image],
  periodArticleReadIds: ["def"],
  readingTime: { "trace-abc": time(early, late), "film-film-one": time(early), "film-film-two": time(late) },
  scratchResetAt: now,
};
const legacy = {
  browsingData: [{ kind: "trace", id: "abc" }],
  readingTime: { "trace-abc": time(early, late) },
};

test("portable history includes only progress, round-trips exact IDs, times, active images and the scratch reset", () => {
  const json = JSON.stringify(historyBackup(local));
  assert.doesNotMatch(json, /PRIVATE|passport|witness|https?:|userCode|contact|token/i);
  const preview = previewHistory(JSON.parse(json), empty);
  assert.deepEqual(preview.progress, {
    ids: local.readIds,
    periodImageIds: local.periodImageReadIds,
    periodArticleIds: local.periodArticleReadIds,
    readingTime: local.readingTime,
    scratchResetAt: now,
  });
  const p = preview.progress;
  assert.equal(revealedScratchFilm(new Set(p.ids), p.readingTime, p.scratchResetAt)?.id, "film-two");
  assert.equal(preview.skipped, 0);
  assert.equal(preview.changed, true);
  const again = previewHistory(JSON.parse(json), local);
  assert.equal(again.added, 0);
  assert.equal(again.updated, 0);
  assert.equal(again.changed, false);
});

test("old personal archives import recognised materials without taking a pass, witness, link or arbitrary fields", () => {
  const archive = personalExport(
    "PRIVATE-CODE",
    [
      { kind: "trace", id: "abc", titleZh: "PRIVATE-TITLE", sourceUrl: "https://private.example" },
      { kind: "image", id: image },
      { kind: "image", id: passive },
      { kind: "period-article", id: "def" },
      { kind: "event", id: retired },
      { kind: "film", id: "main" },
      { kind: "audio", id: audio },
      { kind: "link", id: "one" },
      { kind: "trace", id: "abc" },
      { kind: "image", id: "missing" },
      { kind: "feedback", id: "mail" },
    ],
    { ["image-" + image]: time(), "trace-abc": time(early, late) },
    [{ id: "letter", message: "PRIVATE-MESSAGE" }],
  );
  const old = personalExportFile("json", archive, "zh", { total: 6, images: 2, articles: 1 }, "").content;
  const preview = previewHistory(JSON.parse(old), empty);
  assert.equal(preview.skipped, 2);
  assert.doesNotMatch(JSON.stringify(preview), /PRIVATE|private|missing|mail|feedback/);
  assert.deepEqual(preview.progress.periodArticleIds, ["def"]);
  assert.deepEqual(preview.progress.periodImageIds, [image, passive]);
  assert.deepEqual(
    new Set(preview.progress.ids),
    new Set(["trace-abc", "image-" + image, "event-" + retired, "film-main", "audio-" + audio, "link-one"]),
  );
  assert.deepEqual(preview.progress.readingTime, archive.readingTime);
});

test("passive timeline items never become active without evidence of an opening", () => {
  const passiveOnly = { ...empty, periodImageReadIds: [image], periodArticleReadIds: ["abc"] };
  const out = previewHistory(historyBackup(passiveOnly), empty);
  assert.deepEqual(out.progress.ids, []);
  assert.equal(out.added, 2);
  assert.equal(previewHistory(historyBackup(passiveOnly), passiveOnly).changed, false);
  const old = previewHistory(
    {
      browsingData: [
        { kind: "image", id: image },
        { kind: "period-article", id: "abc" },
      ],
    },
    empty,
  );
  assert.deepEqual(old.progress, out.progress);
  const opened = previewHistory(
    { browsingData: [{ kind: "image", id: image, opened: true, seen: false }] },
    empty,
  );
  assert.deepEqual(opened.progress.ids, ["image-" + image]);
  assert.deepEqual(opened.progress.periodImageIds, []);
});

test("merges first and last timestamps without duplicating an older numeric trace or rolling back a reset", () => {
  const prior = {
    ...empty,
    readIds: ["1", "local-only"],
    readingTime: { "trace-abc": time() },
    scratchResetAt: late,
  };
  const before = structuredClone(prior);
  const result = previewHistory(legacy, prior);
  assert.deepEqual(prior, before);
  assert.deepEqual(result.progress.ids, prior.readIds);
  assert.equal(result.updated, 1);
  assert.equal(result.added, 0);
  assert.deepEqual(result.progress.readingTime, legacy.readingTime);
  assert.equal(previewHistory(historyBackup(local), prior).progress.scratchResetAt, late);
});

test("malformed backups, invalid dates and future dates cannot change local history", () => {
  const malformed = [
    null,
    {},
    false,
    [],
    { browsingData: {} },
    { ...historyBackup(local), version: 99 },
    { browsingData: [null] },
    { browsingData: [{ kind: "trace", id: "../../admin" }] },
    { browsingData: [{ kind: "film-film", id: "one" }] },
    { browsingData: [{ kind: "image", id: image, opened: "true" }] },
    { ...legacy, readingTime: [] },
    ...[time(late, early), time("2026-02-31T01:02:03.000Z"), time("2999-01-01T00:00:00.000Z")].map((d) => ({
      ...legacy,
      readingTime: { "trace-abc": d },
    })),
    {
      ...legacy,
      browsingData: [{ kind: "film", id: "film-one", scratchResetAt: "2999-01-01T00:00:00.000Z" }],
    },
  ];
  for (const bad of malformed) assert.throws(() => previewHistory(bad, empty), /invalid/);
  assert.throws(() => historyBackup(empty), /empty/);
  assert.throws(() => previewHistory({ browsingData: [] }, empty), /empty/);
  const value = JSON.parse(
    '{"browsingData":[{"kind":"trace","id":"abc"}],"readingTime":{"__proto__":{"polluted":true}}}',
  );
  assert.deepEqual(previewHistory(value, empty).progress.readingTime, {});
  assert.equal({}.polluted, undefined);
});

test("a full pass rejects an oversized union instead of truncating older progress", () => {
  const ids = Array.from({ length: 2000 }, (_, i) => "local-" + i);
  const incoming = historyBackup(local);
  assert.throws(() => previewHistory(incoming, { ...empty, readIds: ids }), /capacity/);
  assert.throws(() => previewHistory(incoming, { ...empty, periodImageReadIds: ids }), /capacity/);
  assert.throws(
    () =>
      previewHistory(incoming, { ...empty, readingTime: Object.fromEntries(ids.map((id) => [id, time()])) }),
    /capacity/,
  );
  assert.throws(
    () => previewHistory({ ...legacy, browsingData: Array(6001).fill(legacy.browsingData[0]) }, empty),
    /capacity/,
  );
});
