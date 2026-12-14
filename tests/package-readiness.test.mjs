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
  const snapshot = JSON.parse(fs.readFileSync("app/data/public-snapshot.json"));
  for (const key of ["traces", "guestbook", "media", "events"]) assert.equal(snapshot[key].length, 0);
  assert.doesNotMatch(fs.readFileSync("app/api-base.ts", "utf8"), /BLOB_READ_WRITE_TOKEN\s*=|ARCHIVE_ADMIN_KEY\s*=/);
});

// Check the review list in both directions. Never add an unexpected file
// automatically. Only macOS filesystem metadata is ignored.
function publicFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = folder + "/" + entry.name;
    if (entry.isFile() && (entry.name === ".DS_Store" || entry.name.startsWith("._"))) return [];
    assert.ok(!entry.name.startsWith("."), "Unexpected hidden public entry: " + path);
    if (entry.isDirectory()) return publicFiles(path);
    assert.ok(entry.isFile(), "Expected a regular public file: " + path);
    assert.ok(fs.statSync(path).size > 0, "Empty public file: " + path);
    return [path];
  });
}

test("every public file is reviewed and every catalogued file exists exactly once", () => {
  const { publicAssetFiles } = JSON.parse(fs.readFileSync("materials/catalog.json"));
  assert.ok(fs.lstatSync("public").isDirectory(), "Expected a local public directory");
  const files = new Set(publicFiles("public"));
  const listed = new Set(publicAssetFiles);
  assert.equal(listed.size, publicAssetFiles.length, "Duplicate publicAssetFiles entry");
  assert.deepEqual([...files.difference(listed)], [], "Unlisted public files require review");
  assert.deepEqual([...listed.difference(files)], [], "Catalogued public files are missing");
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
