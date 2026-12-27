// Offline release preparation only. Never run against the raw comments corpus.
// Usage: node stage-approved-fragments.ts AUTHOR_APPROVED_ONLY.json NEW_EMPTY_OUTPUT_DIR
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { publicFragments, validDate } from "./comment-fragment-logic.ts";
const inputPath = process.argv[2], outPath = process.argv[3];
if (!inputPath || !outPath) throw new Error("Specify an explicitly author-approved JSON release list and a new empty output directory.");
const rows: unknown = JSON.parse(await readFile(resolve(inputPath), "utf8"));
if (!Array.isArray(rows)) throw new Error("Release input must be an array.");
const byDay = new Map<string, unknown[]>();
for (const row of rows) {
  if (!row || typeof row !== "object" || !validDate(row.date) || row.approved !== true ||
      row.authorFinalReview !== true || row.sourceCleared !== true) {
    throw new Error("Release blocked: every input item needs explicit inclusion plus author-final-review and source-rights clearance.");
  }
  if (!byDay.has(row.date)) byDay.set(row.date, []);
  byDay.get(row.date)!.push(row);
}
const staged = Array.from(byDay.entries()).map(([date, list]) => {
  const publicRows = publicFragments(list, date);
  if (publicRows.length !== list.length) throw new Error("Release blocked: malformed or duplicate release entry.");
  const content = JSON.stringify(publicRows);
  const hash = createHash("sha256").update(content, "utf8").digest("hex").slice(0, 16);
  const basename = date + "-" + hash + ".json";
  return { date, basename, content };
});
const root = resolve(outPath);
await mkdir(root, { recursive: true });
if ((await readdir(root)).length !== 0) throw new Error("Refusing existing output contents. Use a new staging directory.");
const publicDirectory = join(root, "public", "comment-fragments");
const sourceDirectory = join(root, "app", "data");
await mkdir(publicDirectory, { recursive: true });
await mkdir(sourceDirectory, { recursive: true });
const manifest: Record<string,string> = {};
for (const item of staged) {
  await writeFile(join(publicDirectory, item.basename), item.content);
  manifest[item.date] = "/comment-fragments/" + item.basename;
}
await writeFile(join(sourceDirectory, "approved-comment-fragments.ts"),
  "// Generated from explicit author approval.\nexport const approvedFragmentFiles: Readonly<Record<string, string>> = " + JSON.stringify(manifest, null, 2) + ";\n");
console.log("Staged authorized day files:", staged.length, "public entries:", rows.length);
