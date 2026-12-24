import type { ReaderActivity } from "./reader-activity";
import type { PROJECT_SOURCE } from "./project-contact";
export type OpeningTimes = Record<string, { firstOpenedAt: string; lastOpenedAt: string }>;
const validId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,100}$/.test(value) && !["__proto__", "prototype", "constructor"].includes(value);
export function cleanIds(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(validId))].slice(0, 2000) : [];
}
export function cleanScratchResetAt(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const at = Date.parse(value);
  if (!Number.isFinite(at) || at < 0 || at > Date.now() + 300000) return;
  const iso = new Date(at).toISOString();
  return iso === value ? iso : undefined;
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
  if (typeof value.status === "string" && ["queued", "pending", "approved", "not-used", "unconfirmed"].includes(value.status))
    result.status = value.status;
  return result;
}
export function ownLocalWitnesses(history: unknown[], userCode: string) {
  return history.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter((item) => Boolean(userCode) && item.userCode === userCode && item.recordKind !== "feedback" && item.recordKind !== "guestbook" && item.record && typeof item.record === "object")
    .map((item) => safeWitness({ ...(item.record as object), id: item.id, createdAt: item.createdAt, status: item.status }));
}
export function personalExport(userCode: string, materials: Record<string, unknown>[], readingTime: OpeningTimes, witnesses: Record<string, unknown>[]) {
  return {
    userCode,
    browsingData: materials.map((item) => Object.fromEntries(
      ["id", "kind", "type", "titleZh", "titleEn", "sourceUrl", "imageUrl", "playbackUrl", "downloadUrl"]
        .filter((key) => typeof item[key] === "string" && item[key]).map((key) => [key, item[key]])
    )),
    readingTime: cleanOpeningTimes(readingTime),
    witnesses: witnesses.map(safeWitness),
  };
}

export const exportFormats = ["txt", "html", "csv", "md", "json"] as const;
export type ExportFormat = (typeof exportFormats)[number];

type ArchiveArgs = [
  data: ReturnType<typeof personalExport> & {
    activities?: (ReaderActivity & { action: string })[];
    source?: typeof PROJECT_SOURCE;
    incomplete?: boolean;
  },
  locale: "zh" | "en",
  counts: { total: number; images: number; articles: number },
  emptyText: string,
  incompleteText?: string,
];

export const mainFilmTitle = {
  zh: "为三月的第三个星期作见证",
  en: "Bearing witness to the third week of March",
};

// Keep submission and activity IDs for local merging only. The material IDs
// are different: the history importer needs them to recognise opened items.
function downloadData(data: ArchiveArgs[0]) {
  const titles = new Map<string, string>();
  const witnesses = data.witnesses.map(({ id, ...entry }) => {
    if (id && entry.title) titles.set(id, entry.title);
    return entry;
  });
  // Name an instruction step only when the reader still has the card.
  for (const item of data.activities ?? []) {
    if (item.kind === "instruction" && item.id && item.title) titles.set(item.id, item.title);
  }
  const activities = data.activities?.map(({ id, receipt: _receipt, ...entry }) => {
    if (!id || entry.title || entry.detail) return entry;
    if (entry.kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(id)) return { ...entry, detail: id };
    if (["contribution", "contribution-status", "instruction-step"].includes(entry.kind) && titles.has(id))
      return { ...entry, title: titles.get(id) };
    return entry;
  });
  return { ...data, witnesses, ...(activities && { activities }) };
}

// A single, ordered description of the archive for the four readable formats.
function describeArchive(...[data, locale, counts, emptyText, incompleteText]: ArchiveArgs) {
  const zh = locale === "zh";
  const title = zh ? "300条痕迹 · 我的足迹与见证" : "300 Traces · My reading history and contributions";
  const labels = {
    kind: zh ? "类型" : "Type",
    id: zh ? "编号" : "ID",
    first: zh ? "首次打开" : "First opened",
    last: zh ? "最近打开" : "Last opened",
    playback: zh ? "播放记录" : "Playback record",
    sourceUrl: zh ? "来源链接" : "Source link",
    imageUrl: zh ? "图片文件" : "Image file",
    playbackUrl: zh ? "播放链接" : "Playback link",
    downloadUrl: zh ? "下载链接" : "Download link",
    createdAt: zh ? "提交时间" : "Submitted",
    date: zh ? "日期" : "Date",
    publishedAt: zh ? "发布时间" : "Published",
    name: zh ? "署名" : "Name",
    url: zh ? "链接" : "Link",
    excerpt: zh ? "摘要" : "Excerpt",
    caption: zh ? "说明" : "Caption",
    reason: zh ? "添加理由" : "Reason",
    message: zh ? "留言" : "Message",
    code: zh ? "回执码" : "Receipt code",
    total: zh ? "总痕迹" : "Items opened",
    images: zh ? "按日期浏览的图片" : "Images shown in the timeline",
    articles: zh ? "按日期浏览的文章" : "Articles shown in the timeline",
    status: zh ? "状态" : "Status",
    rating: zh ? "评分" : "Rating",
    count: zh ? "次数" : "Count",
    firstAt: zh ? "首次操作" : "First action",
    at: zh ? "最近操作" : "Last action",
    detail: zh ? "内容" : "Details",
    zhihu: zh ? "知乎" : "Zhihu",
    email: zh ? "联系邮箱" : "Contact email",
  };
  type Key = keyof typeof labels;
  type Entry = { heading: string; fields: Partial<Record<Key, string>> };
  type Section = { title: string; note?: string; entries: Entry[] };
  const keys = Object.keys(labels) as Key[];
  const kinds: Record<string, string> = zh
    ? {
        trace: "痕迹",
        "period-article": "日期文章",
        image: "图片",
        event: "事件",
        audio: "声音",
        film: "影像",
        link: "链接",
      }
    : {
        trace: "Trace",
        "period-article": "Article by date",
        image: "Image",
        event: "Event",
        audio: "Sound",
        film: "Film",
        link: "Link",
      };
  const kindLabel = (key: unknown, fallback: string) =>
    typeof key === "string" && Object.prototype.hasOwnProperty.call(kinds, key) ? kinds[key] : fallback;
  const unknown = zh ? "未知" : "Unknown";
  const states: Record<string, [string, string]> = {
    received: ["已收到","Received"], read: ["已读","Read"], handled: ["已处理","Handled"],
    pending: ["待审核","Pending"], approved: ["已收录","Published"], "not-used": ["未收录","Not selected"],
    unconfirmed: ["待确认","Unconfirmed"], queued: ["待发送","Queued"],
    ready: ["未开始","Not started"], started: ["进行中","In progress"], done: ["已完成","Completed"],
    added: ["已添加","Added"], removed: ["已移除","Removed"],
    zh: ["中文","Chinese"], en: ["英文","English"], both: ["中英双语","Chinese and English"],
    on: ["开启","On"], off: ["关闭","Off"], bilibili: ["哔哩哔哩","Bilibili"], vimeo: ["Vimeo","Vimeo"],
  };
  const status = (key?: string) => key && Object.prototype.hasOwnProperty.call(states,key) ? states[key][zh ? 0 : 1] : key;
  const sections: Section[] = [
    {
      title: zh ? "阅读足迹" : "Reading history",
      entries: [
        {
          heading: "",
          fields: {
            code: data.userCode,
            total: String(counts.total),
            images: String(counts.images),
            articles: String(counts.articles),
          },
        },
      ],
    },
    {
      title: zh ? "我遇见过的内容" : "What I’ve explored",
      note: data.browsingData.length ? "" : zh ? "还没有阅读足迹。" : "No reading history yet.",
      entries: data.browsingData.map((item) => {
        const kind = kindLabel(item.kind, kinds.trace);
        const mainTitle = item.kind === "film" && item.id === "main" ? mainFilmTitle[locale] : "";
        const title = zh ? item.titleZh || item.titleEn : item.titleEn || item.titleZh;
        const key = `${item.kind === "period-article" ? "trace" : item.kind}-${item.id}`;
        const times = data.readingTime[key];
        return {
          heading: String(title || mainTitle || kind),
          fields: {
            ...item,
            ...(item.playedThrough === true ? {playback: zh ? "已播完" : "Played through"} : {}),
            kind,
            first: times?.firstOpenedAt || unknown,
            last: times?.lastOpenedAt || unknown,
          },
        };
      }),
    },
    {
      title: zh ? "我留下的见证" : "My contributions",
      note: incompleteText || (data.witnesses.length ? "" : emptyText),
      entries: data.witnesses.map((witness) => {
        const kind = kindLabel(witness.kind, zh ? "见证" : "Contribution");
        return { heading: witness.title || kind, fields: { ...witness, kind, status: status(witness.status) } };
      }),
    },
  ];
  if (data.activities) sections.push({
    title: zh ? "我的参与记录" : "My activity",
    note: zh ? "按本浏览器保存的记录汇总。重复操作合并计数。" : "Based on records in this browser. Repeated actions are grouped.",
    entries: data.activities.map(item => ({
      heading: item.action,
      fields: {
        detail: item.title || item.detail, status: status(item.status),
        rating: item.rating ? String(item.rating) + "/5" : undefined,
        count: item.count ? String(item.count) : undefined,
        firstAt: item.firstAt !== item.at ? item.firstAt : undefined, at: item.at,
      },
    })),
  });
  if (data.source) sections.push({
    title: zh ? "作品来源与联系" : "Project and contact",
    entries: [{ heading: zh ? "300条痕迹" : "300 Traces", fields: data.source }],
  });
  return { title, locale, sections, labels, keys };
}

type Archive = ReturnType<typeof describeArchive>;

function textArchive({ title, sections, labels, keys }: Archive, markdown: boolean) {
  const lines: string[] = [];
  function plain(value: string) {
    return markdown ? value.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/</g, "&lt;") : value;
  }
  function heading(level: number, value: string) {
    lines.push((markdown ? "#".repeat(level) + " " : "") + plain(value), "");
  }
  heading(1, title);
  for (const section of sections) {
    heading(2, section.title);
    if (section.note) lines.push(plain(section.note), "");
    for (const { heading: name, fields } of section.entries) {
      if (name) heading(3, name);
      for (const key of keys) {
        const value = fields[key];
        if (value) lines.push(`${markdown ? "- " : ""}${labels[key]}: ${plain(value)}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

function csvArchive({ sections, labels, keys, locale }: Archive) {
  // Quoting alone does not keep a spreadsheet from evaluating a formula.
  function cell(value: string) {
    const prefix = /^(?:[\t\r\n]|[\s\u0000-\u001f]*[=+\-@＝＋－＠])/u.test(value) ? "'" : "";
    return `"${prefix}${value.replace(/"/g, '""')}"`;
  }
  const headers = locale === "zh" ? ["分类", "标题", "备注"] : ["Section", "Title", "Note"];
  const rows = [[...headers, ...keys.map((key) => labels[key])]];
  for (const { title, entries, note } of sections) {
    if (!entries.length) rows.push([title, "", note || "", ...keys.map(() => "")]);
    for (const { heading, fields } of entries) {
      rows.push([title, heading, note || "", ...keys.map((key) => fields[key] || "")]);
    }
  }
  return "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

function htmlArchive({ title, sections, labels, keys, locale }: Archive) {
  function escape(value: string) {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  const body = sections
    .map(({ title, note, entries }) => {
      const items = entries
        .map(({ heading, fields }) => {
          const pairs = keys
            .map((key) => {
              const value = fields[key];
              if (!value) return "";
              const text = escape(value);
              const link = /url$/i.test(key) && /^https?:\/\//i.test(value);
              const content = key === "email" ? `<a href="mailto:${text}">${text}</a>` : link ? `<a href="${text}" rel="noreferrer">${text}</a>` : text;
              return `<dt>${labels[key]}</dt><dd>${content}</dd>`;
            })
            .join("");
          return `<article>${heading ? `<h3>${escape(heading)}</h3>` : ""}<dl>${pairs}</dl></article>`;
        })
        .join("\n");
      return `<section><h2>${title}</h2>${note ? `<p>${escape(note)}</p>` : ""}${items}</section>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>
body{max-width:44rem;margin:auto;padding:clamp(1rem,5vw,4rem);background:#faf9f4;color:#263e3b;font:1rem/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3{font-family:Georgia,"Songti SC",serif;line-height:1.4;text-wrap:balance}
h1{font-size:clamp(1.6rem,5vw,2.4rem)}h2{margin:2em 0 .5em;border-bottom:1px solid #9baea9}h3{margin-bottom:0}
article+article{border-top:1px solid #d8dfda}dl{display:grid;grid-template-columns:minmax(5em,28%) 1fr;gap:.4em 1em}
dt{color:#526661}dd{margin:0;white-space:pre-wrap}a{color:#285b58;text-underline-offset:.2em}
@media(max-width:30rem){dl{display:block}dt{margin-top:.6em;font-size:.85em}}
@media print{body{background:white;color:black;padding:0;font-size:10pt}article{break-inside:avoid}h2,h3{break-after:avoid}}
</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

export function personalExportMarkdown(...[data, ...options]: ArchiveArgs) {
  return textArchive(describeArchive(downloadData(data), ...options), true);
}

export function personalExportFile(
  format: ExportFormat,
  ...[data, ...options]: ArchiveArgs
): { content: string; mime: string } {
  const visible = downloadData(data);
  if (format === "json")
    return { content: JSON.stringify(visible, null, 2), mime: "application/json;charset=utf-8" };
  const archive = describeArchive(visible, ...options);
  switch (format) {
    case "txt":
      return { content: textArchive(archive, false), mime: "text/plain;charset=utf-8" };
    case "md":
      return { content: textArchive(archive, true), mime: "text/markdown;charset=utf-8" };
    case "csv":
      return { content: csvArchive(archive), mime: "text/csv;charset=utf-8" };
    case "html":
      return { content: htmlArchive(archive), mime: "text/html;charset=utf-8" };
  }
}
