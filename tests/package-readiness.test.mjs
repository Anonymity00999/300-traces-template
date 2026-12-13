import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL } from "../app/data/film-entrance.ts";
import { SCRATCH_FILMS, SCRATCH_FILMS_ENABLED } from "../app/data/scratch-films.ts";

test("reproduction has code, API, materials, history and no inherited audience records", () => {
  for (const file of ["api/progress.ts", "api/participant-export.ts", "app/participant-data.ts",
    "materials/catalog.json", "replication-manifest.json", ".env.example", "AGENTS.md"])
    assert.ok(fs.existsSync(file), file);
  const catalog = JSON.parse(fs.readFileSync("materials/catalog.json"));
  assert.equal(catalog.articleCount, 294);
  for (const asset of catalog.publicAssetFiles) assert.ok(fs.statSync(asset).size > 0, asset);
  const snapshot = JSON.parse(fs.readFileSync("app/data/public-snapshot.json"));
  for (const key of ["traces", "guestbook", "media", "events"]) assert.equal(snapshot[key].length, 0);
  assert.doesNotMatch(fs.readFileSync("app/api-base.ts", "utf8"), /BLOB_READ_WRITE_TOKEN\s*=|ARCHIVE_ADMIN_KEY\s*=/);
});

test("material catalog reflects configured film routes, including optional Bilibili links", () => {
  const catalog = JSON.parse(fs.readFileSync("materials/catalog.json"));
  assert.equal(catalog.mainVideo.vimeo, MAIN_VIMEO_URL);
  assert.equal(catalog.mainVideo.bilibili, MAIN_BILIBILI_URL || null);
  assert.equal(catalog.scratchVideos.enabled, SCRATCH_FILMS_ENABLED);
  assert.deepEqual(catalog.scratchVideos.urls,
    Object.fromEntries(SCRATCH_FILMS.map(({ id, url }) => [id, url || null])));
  assert.deepEqual(catalog.scratchVideos.vimeoUrls,
    Object.fromEntries(SCRATCH_FILMS.map(({ id, vimeoUrl }) => [id, vimeoUrl || null])));
  const check = spawnSync(process.execPath, ["scripts/maintain.mjs", "--check"], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stdout + check.stderr);
});
