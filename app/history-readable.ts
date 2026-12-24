// Readers may still have one of the four human-readable exports. Only the
// material identifiers and their opening dates can become reading progress.
// Never create a document from HTML, follow a link, or evaluate spreadsheet cells.
import type { OpeningTimes } from "./participant-data";

type ReadableFormat = "txt" | "md" | "csv" | "html";
const kinds = ["trace", "period-article", "image", "event", "audio", "film", "link"];
const formats = [
  {
    title: "300条痕迹 · 我的足迹与见证",
    sections: ["阅读足迹", "我遇见过的内容", "我留下的见证"],
    pass: ["回执码", "阅读凭证"],
    playback: ["播放记录", "已播完"],
    fields: ["类型", "编号", "首次打开", "最近打开"],
    kinds: ["痕迹", "日期文章", "图片", "事件", "声音", "影像", "链接"],
    unknown: "未知",
    csv: '"分类","标题","备注",',
  },
  {
    title: "300 Traces · My reading history and contributions",
    sections: ["Reading history", "What I’ve explored", "My contributions"],
    pass: ["Receipt code", "Reading pass"],
    playback: ["Playback record", "Played through"],
    fields: ["Type", "ID", "First opened", "Last opened"],
    kinds: ["Trace", "Article by date", "Image", "Event", "Sound", "Film", "Link"],
    unknown: "Unknown",
    csv: '"Section","Title","Note",',
  },
];
type Format = (typeof formats)[number];
type Add = (fields: string[]) => void;

function check(valid: unknown): asserts valid {
  if (!valid) throw Error("invalid_history");
}

function after(text: string, prefix: string) {
  check(text.startsWith(prefix));
  return text.slice(prefix.length);
}

// Older exports use the reading-pass label for the same value.
function readCode(text: string, format: Format, label: (name: string) => string) {
  const prefix = format.pass.map(label).find(value => text.startsWith(value));
  check(prefix);
  return text.slice(prefix.length);
}

// Handle quotes and embedded newlines without splitting on lines or commas.
// The archive writer always quotes every field, including empty ones.
function csv(text: string, format: Format, add: Add) {
  const field = /"((?:[^"]|"")*)"([,\n]|$)/y;
  function row() {
    const cells: string[] = [];
    for (;;) {
      const match = field.exec(text);
      check(match && cells.length < 64);
      cells.push(match[1].replace(/""/g, '"'));
      if (match[2] !== ",") return cells;
    }
  }
  const headers = row();
  const pass = headers.findIndex(name => format.pass.includes(name));
  check(pass >= 7 && format.fields.every((key, i) => headers[i + 3] === key));
  const summary = row();
  const [first, items, witnesses] = format.sections;
  check(summary.length === headers.length && summary[0] === first);
  for (;;) {
    const cells = row();
    check(cells.length === headers.length);
    if (cells[0] === witnesses) return summary[pass].replace(/^'(?=-)/, "");
    check(cells[0] === items);
    if (!cells[1] && cells[2] && !cells[3]) continue; // Empty archive note.
    cells[4] = cells[4].replace(/^'(?=-)/, ""); // Writer's formula protection.
    add([...cells.slice(3, 7), headers[7] === format.playback[0] ? cells[7] : ""]);
  }
}

function plain(text: string, format: Format, add: Add, markdown: boolean) {
  const [first, items, witnesses] = format.sections;
  const section = markdown ? "## " : "";
  const label = markdown ? "- " : "";
  const start = (markdown ? "# " : "") + format.title + "\n\n" + section + first + "\n\n";
  const body = after(text, start);
  const header = "\n\n" + section + items + "\n\n";
  const from = body.indexOf(header);
  const until = (body + "\n\n").indexOf("\n\n" + section + witnesses + "\n\n", from + header.length);
  check(from > 0 && until > from);
  const code = readCode(body.slice(0, from).split("\n", 1)[0], format, name => label + name + ": ");
  const blocks = body.slice(from + header.length, until).split("\n\n", 10002);
  check(blocks.length <= 10000);
  let found = false;
  for (const block of blocks) {
    if (!block.startsWith(label + format.fields[0] + ": ")) {
      // A broken type label must not silently drop the rest of a valid entry.
      check(!block.includes("\n" + label + format.fields[1] + ": "));
      continue;
    }
    found = true;
    const [a,b,c,d,extra] = block.split("\n", 5);
    const fields = [a,b,c,d].filter((x) => x !== undefined);
    check(fields.length === 4);
    add([...fields.map((value, i) => after(value, label + format.fields[i] + ": ")),
      extra === label + format.playback.join(": ") ? format.playback[1] : ""]);
  }
  check(
    found || (blocks.length === 1 && ["还没有阅读足迹。", "No reading history yet."].includes(blocks[0])),
  );
  return code;
}

function html(text: string, format: Format, add: Add) {
  check(text.startsWith("<!doctype html>") && text.endsWith("</main></body></html>"));
  const [first, items, witnesses] = format.sections;
  const head = "<main><h1>" + format.title + "</h1><section><h2>" + first + "</h2><article><dl>";
  const start = text.indexOf(head);
  check(start >= 0);
  const sections = text.slice(start + head.length).split("</section>\n<section><h2>", 4);
  // New downloads append participation and public contact sections.
  // Parse only the material block, never user text from later sections.
  check(sections.length >= 3 && sections[2].startsWith(witnesses + "</h2>"));
  const pair = (label: string) => "<dt>" + label + "</dt><dd>";
  const code = readCode(sections[0].split("</dd>", 1)[0], format, pair);
  const content = after(sections[1], items + "</h2>");
  if (content === "<p>还没有阅读足迹。</p>" || content === "<p>No reading history yet.</p>") return code;
  const entries = content.split("\n<article>", 2002);
  check(entries.length <= 2000 && content.startsWith("<article>"));
  for (const entry of entries) {
    const split = entry.indexOf("</h3><dl>");
    check(split >= 0 && entry.endsWith("</dl></article>"));
    const fields = entry.slice(split + "</h3><dl>".length).split("</dd>", 5);
    check(fields.length === 5);
    add([...format.fields.map((name, i) => after(fields[i], pair(name))),
      fields[4] === pair(format.playback[0]) + format.playback[1] ? format.playback[1] : ""]);
  }
  return code;
}

export function readHistoryText(raw: string, extension: ReadableFormat) {
  const text = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trimEnd();
  const format = formats.find((f) =>
    extension === "csv"
      ? text.startsWith(f.csv)
      : extension === "html"
        ? text.includes("<title>" + f.title + "</title>")
        : text.startsWith((extension === "md" ? "# " : "") + f.title + "\n"),
  );
  check(format && !text.includes("\0"));
  const readingTime: OpeningTimes = {};
  const browsingData: { kind: string; id: string; playedThrough?: boolean }[] = [];
  const add: Add = ([label, id, firstOpenedAt, lastOpenedAt, playback]) => {
    const kind = kinds[format.kinds.indexOf(label)];
    check(kind && /^[\w-]{1,100}$/.test(id) && browsingData.length < 2000);
    const ended = (kind === "audio" || (kind === "film" && id === "main")) && playback === format.playback[1];
    browsingData.push({ kind, id, ...(ended ? {playedThrough: true} : {}) });
    if (firstOpenedAt === format.unknown && lastOpenedAt === format.unknown) return;
    check(firstOpenedAt.length === 24 && lastOpenedAt.length === 24 && firstOpenedAt <= lastOpenedAt);
    for (const date of [firstOpenedAt, lastOpenedAt]) {
      const stamp = Date.parse(date);
      check(Number.isFinite(stamp) && new Date(stamp).toISOString() === date);
    }
    const key = (kind === "period-article" ? "trace" : kind) + "-" + id;
    const previous = readingTime[key];
    check(!previous || (previous.firstOpenedAt === firstOpenedAt && previous.lastOpenedAt === lastOpenedAt));
    readingTime[key] = { firstOpenedAt, lastOpenedAt };
  };
  const userCode =
    extension === "csv"
      ? csv(text, format, add)
      : extension === "html"
        ? html(text, format, add)
        : plain(text, format, add, extension === "md");
  check(/^[\w-]{1,80}$/.test(userCode));
  return { userCode, browsingData, readingTime, witnesses: [] };
}
