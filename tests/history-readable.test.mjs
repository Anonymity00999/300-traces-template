import test from "node:test";
import assert from "node:assert/strict";
import { readHistoryText } from "../app/history-readable.ts";
import { personalExportFile, personalExport, recordOpening } from "../app/participant-data.ts";

const code = "0123456789abcdef0123456789abcdef";
const labels = ["trace", "period-article", "image", "event", "audio", "film", "link"];
const browsingData = labels.map((kind, i) => ({ id: i < 2 ? "common" : "article_" + i, kind }));
const title = '保留 "引号"，含逗号,\r\n多行内容 <img src="/external">\n\n## 双语 Title';
const first = "2026-03-18T01:15:00.000Z";
const last = "2026-03-21T17:23:45.987Z";
const times = recordOpening(recordOpening({}, "trace-common", first), "trace-common", last);
const data = personalExport(
  code,
  browsingData.map((item) => ({
    ...item,
    titleZh: title,
    titleEn: title,
    sourceUrl: "https://example.org/page?a=1&b=2",
  })),
  times,
  [
    {
      id: "private",
      kind: "image",
      title: "My contributions",
      message: 'No "private" text.\n\nType: Sound\nID: private\nFirst opened: Unknown\nLast opened: Unknown',
    },
  ],
);
const empty = personalExport(code, [], {}, []);
const counts = { total: 5, articles: 1, images: 1 };
function archive(format, locale, source = data) {
  return personalExportFile(format, source, locale, counts, "Nothing submitted.").content;
}

for (const extension of ["txt", "md", "csv", "html"]) {
  test(extension + " recovers only item references and opening dates from both readable exports", () => {
    for (const locale of ["zh", "en"]) {
      const content = archive(extension, locale);
      const [label, oldLabel] = locale === "zh" ? ["回执码", "阅读凭证"] : ["Receipt code", "Reading pass"];
      assert.ok(content.includes(label));
      assert.ok(!content.includes(oldLabel));
      const legacy = content.replace(label, oldLabel);
      for (const text of [content, legacy, "\uFEFF" + content.replace(/^\uFEFF/, "").replace(/\r?\n/g, "\r\n")]) {
        assert.deepEqual(readHistoryText(text, extension), {
          browsingData,
          readingTime: times,
          userCode: code,
          witnesses: [],
        });
      }
      assert.deepEqual(readHistoryText(archive(extension, locale, empty), extension).browsingData, []);
      assert.throws(() => readHistoryText(content.replace(first, "invalid"), extension));
      assert.throws(() => readHistoryText(content.replace("common", "../bad"), extension));
      assert.throws(() => readHistoryText(content.slice(0, 100), extension));
      assert.throws(() => readHistoryText("300 Traces", extension));
    }
  });
}

test("malformed CSV text cannot turn a submitted message into a material", () => {
  assert.throws(() =>
    readHistoryText(archive("csv", "en").replace('"Reading history"', '"Reading history'), "csv"),
  );
  assert.throws(() =>
    readHistoryText(
      archive("csv", "en").replace(
        '"My contributions","My contributions"',
        '"What I’ve explored","My contributions"',
      ),
      "csv",
    ),
  );
});

test("HTML parsing does not construct a document, call a URL, or copy HTML into a recovered item", () => {
  const html = archive("html", "en");
  assert.ok(html.includes("&lt;img"));
  const text = html
    .replace("&lt;img", "<img")
    .replace("&gt;", ">")
    .replace("https://example.org", "javascript:void(0)");
  const result = readHistoryText(text, "html");
  assert.deepEqual(result.browsingData, browsingData);
  assert.doesNotMatch(JSON.stringify(result), /javascript:|img|external|private/);
});
