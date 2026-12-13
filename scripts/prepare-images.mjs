// Offline publish step. The site and its builds never need native image tools.
// Run with Node 24, ffprobe and cwebp after changing a photograph or cover.
// Leave existing assets alone: old pages may still reference a previous digest.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { resolve } from "node:path";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";

const root = resolve(import.meta.dirname, "..");
const local = path => resolve(root, "public" + path);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const photos = {};
const covers = {};
const sourceDigests = {};

function original(url) {
  if (!/^\/(period-images|media)\/[\w-]+\.(jpe?g|png|webp)$/i.test(url)) throw Error("Unexpected image path: " + url);
  const file = local(url);
  const bytes = fs.readFileSync(file);
  const [width, height] = execFileSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
    "-of", "csv=p=0", file,
  ], {encoding:"utf8"}).trim().split(",").map(Number);
  if (!width || !height) throw Error("No dimensions for " + url);
  sourceDigests[url] = digest(bytes);
  return {url, width, height, bytes:bytes.length};
}

function encode(input, width, quality) {
  const height = Math.round(input.height * width / input.width);
  const bytes = execFileSync("cwebp", [
    "-quiet", "-sharp_yuv", "-m", "5", "-q", String(quality), "-metadata", "none",
    "-resize", String(width), String(height), local(input.url), "-o", "-",
  ], {maxBuffer: 8 * 1024 * 1024});
  if (bytes.toString("ascii",8,12) !== "WEBP") throw Error("Invalid encoding for " + input.url);
  const url = input.url.replace(/\/([^/]+)\.\w+$/, "/reader/$1-" + width + "-" + digest(bytes).slice(0,16) + ".webp");
  return {url, width, height, bytes};
}

function save({url, width, height, bytes}) {
  const target = local(url);
  fs.mkdirSync(resolve(target, ".."), {recursive:true});
  if (fs.existsSync(target)) {
    if (!bytes.equals(fs.readFileSync(target))) throw Error("Conflicting file: " + target);
  } else fs.writeFileSync(target, bytes, {flag:"wx"});
  return {url, width, height, bytes:bytes.length};
}

for (const {imageUrl} of PERIOD_IMAGES.filter(p => p.status === "approved")) {
  const source = original(imageUrl);
  const width = Math.min(source.width, 1280);
  const preview = encode(source, width, 83);
  // Do not transcode an already efficient original for a marginal saving.
  photos[imageUrl] = preview.bytes.length < 0.9 * source.bytes ? save(preview) : source;
}

for (const [key, sizes] of [["mobile",[1040,1456]], ["4k",[1600,1920,2560,2880]]]) {
  const source = original("/media/ocean-walk-" + key + ".webp");
  covers[key] = [...sizes.map(width => save(encode(source, width, 86))), source];
}

const manifest = {covers, photos, sourceDigests};
fs.writeFileSync(resolve(root,"app/data/reader-images.json"), JSON.stringify(manifest,null,2) + "\n");
console.log("Prepared", Object.keys(photos).length, "photographs and two responsive covers.");
