import fs from "node:fs";
import { join } from "node:path";

const data = join(import.meta.dirname, "..", "app", "data");
const main = "film-entrance.ts";
const extras = "scratch-films.ts";

function scratchSlot(id, field) {
  return new RegExp(String.raw`^\s*\{\s*id:\s*"film-${id}",[^{}]*?\b${field}:\s*"([^"\r\n]*)"(?=\s*[,}])`, "dgm");
}

// Only edit the URL literal, and stop if an expected slot is missing or ambiguous.
const slots = [
  ["--vimeo", "主片 Vimeo", main, /^\s*export const MAIN_VIMEO_URL\s*=\s*"([^"\r\n]*)"\s*;/dgm],
  ["--main", "主片 B站", main, /^\s*export const MAIN_BILIBILI_URL\s*=\s*"([^"\r\n]*)"\s*;/dgm],
  ["--one", "彩蛋一 B站", extras, scratchSlot("one", "url")],
  ["--one-vimeo", "彩蛋一 Vimeo", extras, scratchSlot("one", "vimeoUrl")],
  ["--two", "彩蛋二 B站", extras, scratchSlot("two", "url")],
  ["--two-vimeo", "彩蛋二 Vimeo", extras, scratchSlot("two", "vimeoUrl")],
];

function videoUrl(flag, value) {
  if (flag.endsWith("-vimeo")) {
    // Only the optional Vimeo sources can be cleared with an explicit empty argument.
    if (flag !== "--vimeo" && value === "") return "";
    const id = /^https:\/\/vimeo\.com\/([1-9]\d*)\/?$/.exec(value)?.[1];
    if (id) return `https://vimeo.com/${id}`;
    throw new Error(flag + " 只接受 https://vimeo.com/数字，不含其他参数。");
  }
  // Multiple parts can share one BV number. Only the public part selector is kept.
  const match = /^(?:(?:https:\/\/(?:www\.)?|www\.)bilibili\.com\/video\/)?(BV[A-Za-z0-9]{10})\/?(?:\?p=([1-9]\d{0,4}))?$/.exec(value);
  if (!match) throw new Error(flag + " 只接受 BV 号或 B 站 HTTPS 视频链接，可带分集号 ?p=2，不接受其他参数。");
  const [, id, part] = match;
  return "https://www.bilibili.com/video/" + id + (part ? "/?p=" + part : "");
}

function parse(args) {
  const changes = new Map();
  let preview = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--dry-run" && !preview) {
      preview = true;
    } else if (slots.some(([key]) => key === flag) && !changes.has(flag)) {
      changes.set(flag, videoUrl(flag, args[++i]));
    } else {
      throw new Error("仅支持 " + [...slots.map(([key]) => key), "--dry-run"].join("、") + "，每项最多一次。");
    }
  }
  return { changes, preview };
}

function readSource(name) {
  const path = join(data, name);
  const info = fs.lstatSync(path);
  if (!info.isFile()) throw new Error(`${name} 不是普通文件，未写入。`);
  const original = fs.readFileSync(path, "utf8");
  return { name, path, original, next: original, mode: info.mode & 0o777 };
}

function save(files) {
  // The exclusive staging directory also prevents concurrent runs of this command.
  const stage = join(data, ".videos-update");
  fs.mkdirSync(stage);
  try {
    for (const file of files) {
      fs.writeFileSync(join(stage, file.name), file.next, { flag: "wx", mode: file.mode, flush: true });
    }
    for (const file of files) {
      const current = readSource(file.name);
      if (current.original !== file.original || current.mode !== file.mode)
        throw new Error(`${file.name} 已被其他人修改，请核对后重试。`);
    }
    for (const file of files) fs.renameSync(join(stage, file.name), file.path);
  } finally {
    for (const file of files) fs.rmSync(join(stage, file.name), { force: true });
    fs.rmdirSync(stage);
  }
}

function run() {
  const { changes, preview } = parse(process.argv.slice(2));
  const sources = new Map([main, extras].map(name => [name, readSource(name)]));
  const lines = [];
  for (const [flag, label, name, pattern] of slots) {
    const file = sources.get(name);
    const matches = [...file.next.matchAll(pattern)];
    if (matches.length !== 1) throw new Error(`${name} 中无法唯一定位${label}，未写入。`);
    const [start, end] = matches[0].indices[1];
    const current = matches[0][1];
    if (current) videoUrl(flag, current); // Never print unvalidated values from local files.
    const next = changes.get(flag) ?? current;
    file.next = file.next.slice(0, start) + next + file.next.slice(end);
    lines.push(`${label} (${flag})  ${current || "未设置"}${next !== current ? " → " + next : ""}`);
  }
  const dirty = [...sources.values()].filter(file => file.original !== file.next);
  if (!preview && dirty.length) save(dirty);
  console.log(preview ? "仅预览，未写入" : dirty.length ? "已更新本地入口" : "当前视频入口");
  console.log(lines.join("\n"));
  if (!preview && dirty.length) console.log("下一步运行 node scripts/maintain.mjs --refresh 和 npm run test:release");
}

try {
  run();
} catch (error) {
  console.error(error.code === "EEXIST" ? "已有视频入口更新在进行，请稍后重试。" : error.message);
  process.exitCode = 1;
}
