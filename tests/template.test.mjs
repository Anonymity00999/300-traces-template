import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("a fresh clone contains no default connection to another site's API", () => {
  for (const path of ["app/api-base.ts", "app/mainland.ts", "functions/archive-api/index.js"]) {
    assert.doesNotMatch(source(path), /https?:\/\/[a-z\d.-]+(?::\d+)?\/api\b/i, path);
  }
  assert.doesNotMatch(source("app/api-base.ts"), /https?:\/\//);
  assert.match(source("app/api-base.ts"), /VITE_ARCHIVE_API_BASE \|\| ""/);
  for (const line of source(".env.example").split("\n").filter(s => s && !s.startsWith("#"))) {
    assert.match(line, /^[A-Z_]+=$/);
  }
  const snapshot = JSON.parse(source("app/data/public-snapshot.json"));
  assert.deepEqual(Object.keys(snapshot).sort(), ["events", "guestbook", "media", "settings", "traces"]);
});
