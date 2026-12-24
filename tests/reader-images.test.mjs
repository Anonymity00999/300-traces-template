import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { verifyMediaVersions } from "../build/release-files.ts";
import pins from "../build/media-versions.json" with { type: "json" };
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { FILM_DESCRIPTION_AUDIO } from "../app/data/film-description.ts";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import images from "../app/data/reader-images.json" with {type:"json"};

const read = url => readFileSync(new URL("../public" + url, import.meta.url));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function verify(file) {
  const data = read(file.url);
  assert.equal(file.bytes, data.length, file.url);
  assert.ok(file.width > 0 && file.height > 0);
  if (file.url.includes("/reader/")) {
    assert.equal(data.toString("ascii",8,12),"WEBP");
    assert.ok(file.url.endsWith("-" + digest(data).slice(0,16) + ".webp"), file.url);
  }
}

test("reader images match the approved archive and retain an intact original", () => {
  const published = PERIOD_IMAGES.filter(i => i.status === "approved");
  assert.deepEqual(new Set(Object.keys(images.photos)), new Set(published.map(i => i.imageUrl)));
  for (const [url, sha] of Object.entries(images.sourceDigests)) {
    assert.equal(digest(read(url)), sha, "Run node scripts/prepare-images.mjs for " + url);
  }
  for (const [url, photo] of Object.entries(images.photos)) {
    verify(photo);
    assert.ok(images.sourceDigests[url]);
    assert.ok(photo.bytes <= read(url).length, url);
  }
});

test("both cover crops retain their aspect ratio and stay within the first-view budget", () => {
  for (const group of Object.values(images.covers)) {
    const source = group.at(-1);
    assert.ok(images.sourceDigests[source.url]);
    for (const [i, item] of group.entries()) {
      verify(item);
      if (i) assert.ok(item.width > group[i-1].width);
      assert.equal(item.width * source.height, source.width * item.height);
    }
  }
  assert.ok(images.covers.mobile[0].bytes <= 190 * 1024);
  assert.ok(images.covers["4k"][0].bytes <= 210 * 1024);
  const photos = Object.values(images.photos);
  assert.ok(photos.reduce((sum, p) => sum + p.bytes,0) / photos.length < 110 * 1024);
});

test("immutable caching is confined to versioned assets, never the worker or the API", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json",import.meta.url)));
  const cached = config.headers.filter(rule =>
    rule.headers.some(h => h.key.toLowerCase() === "cache-control" && h.value.includes("immutable")));
  assert.deepEqual(cached.map(r=>r.source).sort(), ["/assets/:path*", "/media/reader/:path*", "/period-images/reader/:path*"]);
  const worker = config.headers.find(rule => rule.source === "/reader-sw.js");
  assert.ok(worker.headers.some(h => h.key === "Cache-Control" && /no-cache/.test(h.value)));
  assert.ok(!existsSync(new URL("../public/assets", import.meta.url)), "Reserve /assets for hashed build output");
});

test("one-year caching covers only versioned paths and individually registered reader media", () => {
  const { headers } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  const rules = headers.flatMap(rule => rule.headers
    .filter(h => h.key.toLowerCase() === "cache-control")
    .map(h => [rule.source, h.value]));
  const cache = new Map(rules);
  const year = "public, max-age=31536000";
  const active = Object.keys(pins).filter(url => existsSync(new URL("../public" + url, import.meta.url)));
  const immutable = ["/assets/:path*", "/media/reader/:path*", "/period-images/reader/:path*"];
  // Additional broad rules must not silently cache HTML, the API or the service worker.
  assert.deepEqual(rules.map(([path]) => path).sort(), [...immutable, ...active, "/reader-sw.js"].sort());
  for (const path of immutable) assert.equal(cache.get(path), year + ", immutable", path);
  for (const url of active) assert.equal(cache.get(url), year, url);

  const photos = [...Object.values(images.photos), ...Object.values(images.covers).flat()];
  const sounds = PERIOD_AUDIO.filter(item => item.status === "approved" && item.playbackUrl);
  const narration = Object.values(FILM_DESCRIPTION_AUDIO).flatMap(url =>
    [url, url.replace(/\.mp3$/, ".srt"), url.replace(/\.mp3$/, ".vtt")]);
  const required = [
    ...photos.map(item => item.url).filter(url => !url.includes("/reader/")),
    ...sounds.map(item => item.playbackUrl),
    ...narration,
  ];
  for (const url of required) assert.ok(active.includes(url), url);
  verifyMediaVersions(Object.fromEntries(active.map(url => ["public" + url, digest(read(url))])), pins);
});

test("a cached URL cannot be reused for different bytes after a file is retired", () => {
  const original = { "/media/cover-v1.webp": digest("first version") };
  const changed = digest("second version");
  assert.throws(() => verifyMediaVersions({"public/media/cover-v1.webp": changed}, original), /new URL/);
  assert.doesNotThrow(() => verifyMediaVersions({}, original));
  assert.doesNotThrow(() => verifyMediaVersions({"public/media/cover-v2.webp": changed},
    {...original, "/media/cover-v2.webp": changed}));
});
