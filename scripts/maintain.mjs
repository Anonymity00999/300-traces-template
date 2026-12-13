import fs from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL } from "../app/data/film-entrance.ts";
import { SCRATCH_FILMS, SCRATCH_FILMS_ENABLED } from "../app/data/scratch-films.ts";
import { ARCHIVE_CONFIG } from "../app/data/archive-config.ts";
import { PERIOD_EVENTS } from "../app/data/period-events.ts";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { MEDIA_ALTERNATIVES, audioCaptionSource } from "../app/data/media-alternatives.ts";
import { normalizeRelatedLinks } from "../app/data/site-settings.ts";
import { periodAudioUrl } from "../app/media.ts";

const root = resolve(import.meta.dirname, "..");
const catalogPath = join(root, "materials/catalog.json");
const json = path => JSON.parse(fs.readFileSync(join(root, path), "utf8"));
const dates = ARCHIVE_CONFIG.period.dates;
const approved = item => item.status === "approved";
const count = (items, date) => items.filter(item => item.date === date).length;

function videoLink(url, label, vimeo = false) {
  if (!vimeo && url === "") return null;
  const pattern = vimeo ? /^https:\/\/vimeo\.com\/[1-9]\d*\/?$/ : /^https:\/\/(?:www\.)?bilibili\.com\/video\/BV[A-Za-z0-9]{10}\/?(?:\?p=[1-9]\d{0,4})?$/;
  if (typeof url !== "string" || !pattern.test(url))
    throw new Error(label + " 地址格式不正确，请用 scripts/videos.mjs 设置 HTTPS 链接，B 站分集只保留 ?p= 分集号。");
  return url;
}

function report() {
  // The same three source files as app/data/traces.ts. Never discover material by walking public/.
  const articleDataFiles = [0, 1, 2].map(i => "app/data/trace-data-" + i + ".json");
  const traces = articleDataFiles.flatMap(json);
  const events = PERIOD_EVENTS.filter(item => item.status === "confirmed");
  const images = PERIOD_IMAGES.filter(approved);
  const audio = PERIOD_AUDIO.filter(approved);
  const playable = audio.filter(periodAudioUrl);
  const captioned = playable.filter(item => audioCaptionSource(item.id));
  const captionFiles = captioned.filter(item => audioCaptionSource(item.id).kind === "files");
  const localFiles = playable.filter(item => periodAudioUrl(item).startsWith("/")).length;
  const links = normalizeRelatedLinks(json("app/data/public-snapshot.json").settings.relatedLinks)
    .filter(item => item.enabled);
  const placeholders = traces.filter(item => /^(想法|文章|回答|idea|article|answer)$/i.test(item.excerpt?.trim() || ""));
  const days = dates.map(date => ({
    date, events: count(events, date), images: count(images, date),
    sounds: count(audio, date), playable: count(playable, date),
  }));
  console.log("阅读痕迹 " + traces.length + "，占位摘录 " + placeholders.length + "，可见友情链接 " + links.length);
  console.log("日期          事件  图片  声音  其中可播放");
  for (const day of days)
    console.log(day.date, ...[day.events, day.images, day.sounds, day.playable].map(n => String(n).padStart(4)));
  console.log("合计", events.length + " 条事件，" + images.length + " 张图片，" + audio.length + " 条声音，" + playable.length + " 条可播放。");

  // A repeated source can be intentional. Show the distribution for editorial review.
  console.log("每日新闻出处（按页面署名归组）");
  for (const date of dates) {
    const bySource = new Map();
    for (const item of events.filter(event => event.date === date)) {
      bySource.set(item.sourceLabel, (bySource.get(item.sourceLabel) ?? 0) + 1);
    }
    const labels = [...bySource].map(([label, n]) => n === 1 ? label : label + " × " + n);
    console.log(date, labels.join(" · "));
  }

  console.log("中英同步字幕", captioned.length, "条，其中双语字幕文件", captionFiles.length, "条，发音或声音描述", captioned.length - captionFiles.length, "条。");
  const vimeo = videoLink(MAIN_VIMEO_URL, "主片 Vimeo", true);
  const bilibili = videoLink(MAIN_BILIBILI_URL, "主片 B 站");
  const urls = Object.fromEntries(SCRATCH_FILMS.map(film => [film.id, videoLink(film.url, film.id)]));
  if (SCRATCH_FILMS.length !== 2 || !Object.hasOwn(urls, "film-one") || !Object.hasOwn(urls, "film-two"))
    throw new Error("彩蛋编号不完整或重复。");
  const vimeoUrls = Object.fromEntries(SCRATCH_FILMS.map(film => [
    film.id, film.vimeoUrl ? videoLink(film.vimeoUrl, film.id + " Vimeo", true) : null,
  ]));
  for (const [id, url] of Object.entries(vimeoUrls)) console.log(id, "Vimeo", url || "使用哔哩哔哩");
  const missing = Object.values(urls).filter(url => !url).length;
  const slots = {
    "主片 Vimeo (--vimeo)": vimeo, "主片 B站 (--main)": bilibili,
    "彩蛋一 (--one)": urls["film-one"], "彩蛋二 (--two)": urls["film-two"],
  };
  for (const [label, url] of Object.entries(slots)) console.log(label, url || "待设置");
  console.log("视频链接缺项", Object.values(slots).filter(url => !url).length, "   彩蛋入口", SCRATCH_FILMS_ENABLED ? "开启" : "关闭");

  const gaps = [];
  for (const [kind, items] of [["痕迹", traces], ["事件", events], ["图片", images], ["声音", audio]]) {
    for (const item of items) {
      if (!item.sourceUrl?.trim()) gaps.push(kind + "缺少来源链接 " + (item.sourceId || item.id));
      if (kind === "图片" && !item.imageUrl?.trim()) gaps.push("图片缺少文件链接 " + item.id);
    }
  }
  console.log("素材链接缺项", gaps.length, "（仅检查本地字段，不访问外站）");
  for (const gap of gaps) console.warn(gap);
  if (gaps.length) throw new Error("请先补齐公开素材链接。");

  return {
    articleDataFiles,
    articleCount: traces.length,
    placeholderExcerpts: placeholders.length,
    mainVideo: { vimeo, bilibili, status: bilibili ? "configured" : "awaiting-user-bilibili-url" },
    scratchVideos: {
      enabled: SCRATCH_FILMS_ENABLED, urls, vimeoUrls,
      status: ["configured", "awaiting-one-user-bilibili-url", "awaiting-two-user-bilibili-urls"][missing],
    },
    events: { published: events.length },
    images: { total: PERIOD_IMAGES.length, published: images.length, minimumPerDay: Math.min(...days.map(day => day.images)) },
    sounds: {
      total: PERIOD_AUDIO.length, published: audio.length, playable: playable.length, localFiles,
      publisherHosted: playable.length - localFiles, sourceOnly: audio.length - playable.length,
      previewsHeldBack: PERIOD_AUDIO.filter(item => !approved(item) && MEDIA_ALTERNATIVES[item.id]?.kind === "event-preview").length,
    },
    accessibility: {
      synchronizedAudioCount: captioned.length,
      bilingualSubtitleFilePairs: captionFiles.length,
      playableWithoutTimedCaptions: playable.length - captioned.length,
      externalSoundSummaryCount: audio.filter(item => MEDIA_ALTERNATIVES[item.id]?.kind === "programme-summary").length,
      fullBilingualHprCount: audio.filter(item => {
        const assets = MEDIA_ALTERNATIVES[item.id]?.localizedAssets;
        return item.id.startsWith("hpr") && assets?.zh?.transcriptUrl && assets?.en?.transcriptUrl;
      }).length,
    },
  };
}

function refresh(original, catalog, info) {
  const stage = join(root, "materials/.catalog-update");
  fs.mkdirSync(stage);
  const temporary = join(stage, "catalog.json");
  try {
    fs.writeFileSync(temporary, JSON.stringify(catalog, null, 2) + "\n", {
      flag: "wx", mode: info.mode & 0o777, flush: true,
    });
    const current = fs.lstatSync(catalogPath);
    if (!current.isFile() || current.ino !== info.ino || fs.readFileSync(catalogPath, "utf8") !== original)
      throw new Error("目录已被其他人修改，请核对后重试。");
    fs.renameSync(temporary, catalogPath);
  } finally {
    fs.rmSync(temporary, { force: true });
    fs.rmdirSync(stage);
  }
}

function run(args) {
  if (args.length > 1 || (args.length && !["--check", "--refresh"].includes(args[0])))
    throw new Error("用法 node scripts/maintain.mjs [--check | --refresh]");
  const info = fs.lstatSync(catalogPath);
  if (!info.isFile()) throw new Error("materials/catalog.json 必须是普通文件。");
  const original = fs.readFileSync(catalogPath, "utf8");
  const catalog = JSON.parse(original);
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.publicAssetFiles))
    throw new Error("无法识别现有素材目录，不会覆盖。");
  const changes = [];
  // Only merge the explicit derived fields. Asset membership, rights and archive history stay manual.
  for (const [key, value] of Object.entries(report())) {
    const next = typeof value === "object" && !Array.isArray(value) ? { ...catalog[key], ...value } : value;
    if (isDeepStrictEqual(catalog[key], next)) continue;
    changes.push(key);
    catalog[key] = next;
  }
  if (!changes.length) return console.log("materials/catalog.json 与当前数据一致。");
  if (args[0] === "--refresh") {
    refresh(original, catalog, info);
    console.log("已更新 materials/catalog.json", changes.join(", "));
  } else {
    console.log("目录待刷新", changes.join(", "), "。可运行 node scripts/maintain.mjs --refresh");
    if (args[0] === "--check") process.exitCode = 1;
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.code === "EEXIST" ? "另一个目录更新正在进行。" : error.message);
  process.exitCode = 1;
}
