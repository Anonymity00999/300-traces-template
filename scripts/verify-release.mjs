import { checkBuild } from "./check-delivery.mjs";
import { readFileSync, readdirSync, statSync } from "node:fs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { releaseIdentity } from "../build/release-files.ts";
import { audioLicences, licenceFile } from "../build/audio-licences.ts";
import { createHash } from "node:crypto";
const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, process.argv[2] || "dist");
const manifest = JSON.parse(readFileSync(resolve(dist, "version.json"), "utf8"));
const { sourceHash, sourceFiles } = releaseIdentity(root);
assert.equal(readFileSync(resolve(dist, licenceFile), "utf8"), audioLicences());
assert.equal(manifest.sourceHash, sourceHash, "Source changed after build");
assert.deepEqual(manifest.sourceFiles, sourceFiles, "Release file list differs");
const data = [0, 1, 2].map((i) => readFileSync(resolve(dist, "archive-data/trace-data-" + i + ".json")));
assert.equal(manifest.datasetHash, createHash("sha256").update(Buffer.concat(data)).digest("hex"));
assert.equal(manifest.traceCount, data.flatMap((bytes) => JSON.parse(bytes)).length);
assert.ok(manifest.traceCount && manifest.builtAt);
console.log(
  "Verified release",
  manifest.releaseId,
  manifest.traceCount,
  "traces",
  Object.keys(sourceFiles).length,
  "files",
);

checkBuild(dist);

// Sum file contents, not disk allocation blocks. Ignore filesystem metadata
// on macOS and removable volumes. API functions are deployed separately.
function sizeOf(folder) {
  let files = 0, bytes = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === ".DS_Store" || entry.name.startsWith("._")) continue;
    const file = resolve(folder, entry.name);
    if (entry.isDirectory()) {
      const child = sizeOf(file);
      files += child.files;
      bytes += child.bytes;
    } else {
      assert.ok(entry.isFile(), "Unexpected build entry: " + entry.name);
      files++;
      bytes += statSync(file).size;
    }
  }
  return { files, bytes };
}
console.log("Static build contents", JSON.stringify(sizeOf(dist)));
