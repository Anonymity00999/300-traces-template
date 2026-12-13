/** Personal archive v3: identity, browsing, opening dates, and authored witnesses only. */
export type OpeningTimes = Record<string, { firstOpenedAt: string; lastOpenedAt: string }>;
const validId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,100}$/.test(value) && !["__proto__", "prototype", "constructor"].includes(value);
export function cleanIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(validId))].slice(0, 2000) : [];
}
export function cleanOpeningTimes(value: unknown): OpeningTimes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: OpeningTimes = {};
  for (const [id, times] of Object.entries(value).slice(0, 2000)) {
    if (!validId(id) || !times || typeof times !== "object") continue;
    const { firstOpenedAt, lastOpenedAt } = times as Record<string, unknown>;
    if (typeof firstOpenedAt !== "string" || typeof lastOpenedAt !== "string") continue;
    const first = Date.parse(firstOpenedAt), last = Date.parse(lastOpenedAt);
    if (!Number.isFinite(first) || !Number.isFinite(last) || first > last || last > Date.now() + 300000) continue;
    result[id] = { firstOpenedAt: new Date(first).toISOString(), lastOpenedAt: new Date(last).toISOString() };
  }
  return result;
}
export function mergeOpeningTimes(...inputs: unknown[]): OpeningTimes {
  const result: OpeningTimes = {};
  for (const input of inputs) for (const [id, times] of Object.entries(cleanOpeningTimes(input))) {
    const old = result[id];
    result[id] = old ? {
      firstOpenedAt: old.firstOpenedAt < times.firstOpenedAt ? old.firstOpenedAt : times.firstOpenedAt,
      lastOpenedAt: old.lastOpenedAt > times.lastOpenedAt ? old.lastOpenedAt : times.lastOpenedAt,
    } : times;
  }
  return cleanOpeningTimes(result);
}
export function recordOpening(times: OpeningTimes, id: string, now = new Date().toISOString()): OpeningTimes {
  return mergeOpeningTimes(times, { [id]: { firstOpenedAt: now, lastOpenedAt: now } });
}
export function safeWitness(value: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of ["id", "createdAt", "url", "title", "excerpt", "reason", "message", "name", "publishedAt", "date", "caption", "type", "kind"]) {
    if (typeof value[key] === "string" && value[key]) result[key] = value[key] as string;
  }
  return result;
}
export function ownLocalWitnesses(history: unknown[], userCode: string) {
  return history.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter((item) => item.userCode === userCode && item.recordKind !== "feedback" && item.record && typeof item.record === "object")
    .map((item) => safeWitness({ ...(item.record as object), id: item.id, createdAt: item.createdAt }));
}
export function personalExport(userCode: string, materials: Record<string, unknown>[], readingTime: OpeningTimes, witnesses: Record<string, unknown>[]) {
  return {
    userCode,
    browsingData: materials.map((item) => Object.fromEntries(
      ["id", "kind", "type", "titleZh", "titleEn", "sourceUrl", "imageUrl", "playbackUrl", "downloadUrl", "vimeoUrl", "bilibiliVideoUrl"]
        .filter((key) => typeof item[key] === "string" && item[key]).map((key) => [key, item[key]])
    )),
    readingTime: cleanOpeningTimes(readingTime),
    witnesses: witnesses.map(safeWitness),
  };
}

/** Human-readable companion to the same four-field, privacy-filtered export. */
export function personalExportMarkdown(data: ReturnType<typeof personalExport>, locale: "zh" | "en", counts: { total: number; images: number; articles: number }, emptyText: string, incompleteText = "") {
  const zh = locale === "zh";
  const labels = zh ? { title: "300条痕迹 · 我的足迹与见证", code: "阅读凭证", progress: "阅读足迹", total: "总痕迹", images: "按日期浏览的图片", articles: "按日期浏览的文章", browsing: "我遇见过的内容", kind: "类型", id: "编号", first: "首次打开", last: "最近打开", unknown: "未知", source: "来源链接", image: "图片文件", playback: "播放链接", download: "下载链接", witnesses: "我留下的见证", witness: "见证", date: "时间", link: "链接", excerpt: "摘要", reason: "添加理由", message: "留言" }
    : {
        title: "300 Traces · My reading history and contributions",
        code: "Reading pass",
        progress: "Reading history",
        total: "Items opened",
        images: "Images shown in the timeline",
        articles: "Articles shown in the timeline",
        browsing: "What I’ve explored",
        kind: "Type",
        id: "ID",
        first: "First opened",
        last: "Last opened",
        unknown: "Unknown",
        source: "Source link",
        image: "Image file",
        playback: "Playback link",
        download: "Download link",
        witnesses: "My contributions",
        witness: "Contribution",
        date: "Date",
        link: "Link",
        excerpt: "Excerpt",
        reason: "Reason",
        message: "Message",
      };
  const kinds: Record<string, string> = zh
    ? { trace: "痕迹", "period-article": "日期文章", image: "图片", event: "事件", audio: "声音", film: "影像", link: "链接" }
    : { trace: "Trace", "period-article": "Article by date", image: "Image", event: "Event", audio: "Sound", film: "Film", link: "Link" };
  const kindLabel = (key: unknown, fallback: string) =>
    typeof key === "string" && Object.hasOwn(kinds, key) ? kinds[key] : fallback;
  const lines = [`# ${labels.title}`, "", `${labels.code}${zh ? "：" : ": "}${data.userCode}`, "", `## ${labels.progress}`, "", `- ${labels.total}: ${counts.total}`, `- ${labels.images}: ${counts.images}`, `- ${labels.articles}: ${counts.articles}`, "", `## ${labels.browsing}`, ""];
  if (!data.browsingData.length) lines.push(zh ? "还没有阅读足迹。" : "No reading history yet.");
  for (const item of data.browsingData) {
    const kind = kindLabel(item.kind, kinds.trace);
    const mainTitle = item.kind === "film" && item.id === "main"
      ? (zh ? "为三月的第三个星期作见证" : "Bearing witness to the third week of March")
      : "";
    const title = (zh ? item.titleZh || item.titleEn : item.titleEn || item.titleZh) || mainTitle || kind;
    const key = `${item.kind === "period-article" ? "trace" : item.kind}-${item.id}`;
    const times = data.readingTime[key];
    lines.push(`### ${String(title)}`, "", `- ${labels.kind}: ${kind}`, `- ${labels.id}: ${String(item.id)}`, `- ${labels.first}: ${times?.firstOpenedAt || labels.unknown}`, `- ${labels.last}: ${times?.lastOpenedAt || labels.unknown}`);
    for (const [field, label] of [["sourceUrl", labels.source], ["imageUrl", labels.image], ["playbackUrl", labels.playback], ["downloadUrl", labels.download]]) {
      if (item[field]) lines.push(`- ${label}: ${String(item[field])}`);
    }
    lines.push("");
  }
  lines.push(`## ${labels.witnesses}`, "");
  if (incompleteText) lines.push(incompleteText, "");
  else if (!data.witnesses.length) lines.push(emptyText);
  for (const witness of data.witnesses) {
    lines.push(`### ${kindLabel(witness.kind, labels.witness)} · ${witness.title || witness.message || witness.url || witness.id}`, "", `- ${labels.date}: ${witness.createdAt || ""}`);
    for (const [field, label] of [["url", labels.link], ["excerpt", labels.excerpt], ["reason", labels.reason], ["message", labels.message]]) {
      if (witness[field]) lines.push(`- ${label}: ${witness[field]}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
