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

test("the template keeps the public review check and omits the original intake controls", () => {
  const view = source("app/contribution-review.tsx");
  assert.match(view, /result\.item\?\.id !== item\.id/);
  assert.match(view, /result\.item\.revision !== item\.revision \+ 1/);
  assert.match(view, /publicResponse\.status !== 200/);
  assert.match(view, /!Array\.isArray\(publicData\?\.items\)/);
  assert.match(view, /!publicData\.items\.every\(visibleContribution\)/);
  assert.doesNotMatch(view, /manage=1|#manage|review-maintenance/);
});
