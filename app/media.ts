export function safeExternalVideoUrl(value: unknown, host: RegExp) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && host.test(parsed.hostname) ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function safeVimeoUrl(value: unknown) {
  return safeExternalVideoUrl(value, /(^|\.)vimeo\.com$/i);
}

export function safeZhihuVideoUrl(value: unknown) {
  const url = safeExternalVideoUrl(value, /(^|\.)zhihu\.com$/i);
  if (!url) return "";
  try {
    const pathname = new URL(url).pathname;
    return /\/(?:video|zvideo)(?:\/|$)/i.test(pathname) ? url : "";
  } catch {
    return "";
  }
}

export function safeBilibiliVideoUrl(value: unknown) {
  const url = safeExternalVideoUrl(value, /(^|\.)bilibili\.com$|(^|\.)b23\.tv$/i);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (/(^|\.)bilibili\.com$/i.test(parsed.hostname)) return /^\/video\//i.test(parsed.pathname) ? url : "";
    return url;
  } catch {
    return "";
  }
}

/** Only use canonical video URLs written by scripts/videos.mjs, never share or redirect URLs. */
export function bilibiliEmbedUrl(value: string, verified?: { bvid: string; part: number; cid: string }) {
  const match = /^https:\/\/(?:www\.)?bilibili\.com\/video\/(BV[A-Za-z0-9]{10})\/?(?:\?p=([1-9]\d{0,4}))?$/.exec(value);
  if (!match) return "";
  const [, bvid, part = "1"] = match;
  const params = new URLSearchParams({ bvid });
  if (verified?.bvid === bvid && verified.part === Number(part) && /^[1-9]\d*$/.test(verified.cid)) {
    params.set("cid", verified.cid);
  } else {
    params.set("p", part);
  }
  params.set("autoplay", "1");
  params.set("danmaku", "0");
  return "https://player.bilibili.com/player.html?" + params;
}

export function vimeoEmbedUrl(value: string) {
  try {
    const id = new URL(value).pathname.match(/\/(\d+)(?:\/|$)/)?.[1];
    return id ? `https://player.vimeo.com/video/${id}?dnt=1&title=0&byline=0&portrait=0&api=1&player_id=archive-vimeo` : "";
  } catch {
    return "";
  }
}

export type FilmRoute = "bilibili" | "vimeo";

/** Language determines the initial player, but the reader may choose the other one. */
export function filmForLocale(
  locale: "zh" | "en",
  vimeoUrl: string,
  bilibiliUrl: string,
  route: FilmRoute = locale === "zh" ? "bilibili" : "vimeo",
) {
  return route === "bilibili"
    ? { route, platform: locale === "zh" ? "哔哩哔哩" : "Bilibili", sourceUrl: bilibiliUrl }
    : { route, platform: "Vimeo", sourceUrl: vimeoUrl };
}

/** Keep technical licence terms in the credits, not the audience source label. */
export function visibleSourceLabel(value: string) {
  return value.split(/\s*·\s*/).filter(part => !/^(?:CC(?:0|\s|[-‐])|Public domain\b)/i.test(part.trim())).join(" · ");
}

/** Keep downloadable credit headers intact; the reading view starts with the programme. */
export function transcriptReadingText(value: string) {
  const blocks = value.split(/\r?\n\s*\r?\n/);
  return blocks.length > 1 && /译文语言：/.test(blocks[0]) && /原作及本译文许可：/.test(blocks[0])
    ? blocks.slice(1).join("\n\n") : value;
}

export function audioDuration(value: string | undefined, locale: "zh" | "en") {
  if (!value || locale === "zh") return value;
  if (value === "节目页面") return "Programme page";
  if (value === "来源页面") return "Source page";
  return value.replace(/分钟/g, " min").replace(/分/g, " min ").replace(/秒/g, " sec");
}
import type { PeriodAudio } from "./data/period-audio";

// Curated publisher endpoints only. Public RSS is a playback route, not a licence to mirror.
export const PUBLISHER_AUDIO_HOSTS = new Set([
  "jt.ximalaya.com", "tk.wavpub.com", "dts-api.xiaoyuzhoufm.com", "media.xyzcdn.net",
  "vscs.cctv.cn", "on-demand.radionz.co.nz", "flex.acast.com",
  "audio.audiomeans.fr", "radionuevomundo.cl", "pinecast.com",
  "mediacore-live-production.akamaized.net", "sbs-podcast.streamguys1.com",
]);

export function periodAudioUrl(entry: Pick<PeriodAudio, "playbackUrl" | "publisherStream">) {
  if (entry.playbackUrl?.startsWith("/period-audio/") && !entry.playbackUrl.includes("..") && !entry.playbackUrl.includes("\\")) return entry.playbackUrl;
  if (!entry.publisherStream) return "";
  try {
    const url = new URL(entry.publisherStream.url), evidence = new URL(entry.publisherStream.evidenceUrl);
    if (url.protocol !== "https:" || url.username || url.password || evidence.protocol !== "https:" || evidence.username || evidence.password) return "";
    return PUBLISHER_AUDIO_HOSTS.has(url.hostname) ? url.href : "";
  } catch { return ""; }
}

