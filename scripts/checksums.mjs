// Hash exactly the staged Git blobs, including documentation. No upload.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const cwd = resolve(import.meta.dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd, maxBuffer: 128 * 1024 * 1024 });
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === "--write"), "Expected no options or --write");
const names = git("ls-files", "-z").toString().split("\0").filter(path => path && path !== "checksums.sha256");
const records = names.map(path => {
  assert(!/[\r\n\\]/.test(path), "Unsupported filename");
  return createHash("sha256").update(git("show", ":" + path)).digest("hex") + "  " + path + "\n";
});
if (args.length) writeFileSync(resolve(cwd, "checksums.sha256"), records.join(""));
else assert.equal(git("show", ":checksums.sha256").toString() === records.join(""), true,
  "Staged checksums differ. Review changes before regenerating.");
console.log(names.length, args.length ? "staged hashes written" : "staged hashes verified");
