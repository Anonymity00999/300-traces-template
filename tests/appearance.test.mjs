import { strict as assert } from "node:assert";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { test } from "node:test";
import postcss from "postcss";

const app = new URL("../app/", import.meta.url);
const read = (url) => postcss.parse(readFileSync(url, "utf8"), { from: url.pathname });
const root = read(new URL("globals.css", app));
const imported = [];

// Use the same order as the browser. Tailwind's framework defaults are independent
// of the archive's own CSS, which these tests inspect before minification.
for (const node of [...root.nodes]) {
  if (node.type !== "atrule" || node.name !== "import") continue;
  const path = node.params.replace(/(^["']|["']$)/g, "");
  if (path === "tailwindcss") continue;
  const url = new URL(path, app);
  imported.push(url.href);
  node.replaceWith(...read(url).nodes);
}

const compact = (value) => value.replace(/\s+/g, "");
// Last matching declaration *within the same selector and media query*.
// The actual combination of selectors is covered by the browser checks.
function value(selector, property, media = "") {
  let result;
  root.walkRules((rule) => {
    const scope = rule.parent.type === "root" ? "" : rule.parent.params;
    if (compact(scope ?? "") !== compact(media) || !rule.selectors.includes(selector)) return;
    rule.walkDecls(property, (decl) => {
      result = decl.value;
    });
  });
  assert.ok(result, `Missing ${selector} / ${property} ${media}`);
  return compact(result);
}

test("CSS entry includes each module once and resolves all archive design tokens", () => {
  const directory = new URL("styles/", app);
  // macOS can add AppleDouble metadata next to the real styles on external drives.
  const modules = readdirSync(directory).filter((name) => !name.startsWith("._") && name.endsWith(".css"));
  assert.deepEqual(imported.slice().sort(), modules.map((name) => new URL(name, directory).href).sort());
  const tokens = new Set();
  root.walkDecls(/^--archive-(?:font|color)-/, (decl) => tokens.add(decl.prop));
  root.walkDecls((decl) => {
    for (const [, name] of decl.value.matchAll(/var\(\s*(--archive-(?:font|color)-[\w-]+)/g)) {
      assert.ok(tokens.has(name), `Undefined token ${name} for ${decl.prop}`);
    }
  });
});

test("the full-width film has a local background and one uncropped photograph is shown at a time", () => {
  for (const [query, file] of [["", "4k"], ["(max-width:580px)", "mobile"]]) {
    const image = "/media/ocean-walk-" + file + ".webp";
    assert.ok(value(".media-entrance", "background-image", query).includes(image));
    assert.ok(statSync(new URL("../public" + image, import.meta.url)).size > 0);
  }
  assert.equal(value(".media-entrance", "background-size"), "cover");
  assert.equal(value(".media-entrance", "width"), "100vw");
  assert.equal(value(".period-image-stack > img", "display"), "none");
  assert.equal(value(".period-image-stack > .period-image-primary", "display"), "block");
  const photo = ".period-image-stack > .period-image-primary img";
  assert.equal(value(photo, "object-fit"), "contain");
  assert.equal(value(photo, "transform"), "none");
  assert.doesNotMatch(readFileSync(new URL("period-section.tsx", app), "utf8"), /period-image-note/);
});

test("wide and medium screens show three and two article columns; narrow controls wrap", () => {
  for (const [media, columns] of [
    ["(min-width: 900px)", 3],
    ["(min-width: 581px) and (max-width: 899px)", 2],
  ]) {
    assert.equal(value(".period-image-card", "display", media), "grid");
    assert.equal(
      value(".period-fragments", "grid-template-columns", media),
      `repeat(${columns},minmax(0,1fr))`,
    );
  }
  assert.equal(value(".site-header", "flex-wrap", "(max-width: 390px)"), "wrap");
  assert.equal(value(".header-tools", "width", "(max-width: 390px)"), "100%");
  assert.equal(value(".feedback-field-heading", "flex-wrap"), "wrap");
  assert.equal(
    value(".participant-export-actions", "grid-template-columns", "(max-width: 640px)"),
    "1fr",
  );
  assert.equal(value(".period-sound-continuity", "grid-template-columns", "(max-width: 580px)"), "1fr");
});

test("reading order, related activities, sound, export and Country acknowledgement retain their layout", () => {
  assert.equal(value(".managed-content-order", "display"), "flex");
  assert.equal(value(".managed-content-order", "flex-direction"), "column");
  for (const selector of [
    ".related-link",
    ".related-activity",
    ".recent-media-preview",
    ".period-sound-card",
    ".participant-export-section",
    ".country-flag-pair",
  ]) {
    assert.equal(value(selector, "display"), "grid");
  }
  assert.ok(value(".period-sound-layer", "margin-top"));
  assert.equal(value(".country-flag-mark", "overflow"), "hidden");
  assert.equal(value(".country-acknowledgement", "border-bottom"), "0");
  assert.equal(value(".archive-footer", "border-top"), "0");
});

test("the opening, name river and interaction animations have keyframes and respect reduced motion", () => {
  assert.equal(value(".startup-screen", "min-height"), "100svh");
  assert.equal(value(".startup-center", "display"), "grid");
  assert.equal(value(".surreal-clock-field", "position"), "fixed");
  assert.ok(value(".surreal-clock-second-hand", "transform").includes("--clock-second-angle"));
  assert.equal(value(".interaction-hourglass", "position"), "relative");
  assert.equal(value(".candle-object", "position"), "relative");
  assert.ok(value(".trace-river", "margin-top"));
  assert.ok(Number(value("html.is-cinema body::before", "opacity")) > 0);
  const animations = new Set();
  root.walkAtRules("keyframes", (at) => animations.add(at.params));
  const reduced = "(prefers-reduced-motion: reduce)";
  for (const [selector, animation] of [
    [".startup-clock", "startup-clock-open"],
    [".startup-gradient", "startup-gradient-drift"],
    [".river-name-track", "river-flow"],
    [".interaction-time-echo", "time-echo-in"],
  ]) {
    assert.ok(animations.has(animation), animation);
    assert.ok(value(selector, "animation").includes(animation), selector);
    assert.equal(value(selector, "animation", reduced), "none");
  }
  for (const selector of [
    ".candle-flame",
    ".interaction-hourglass-sand-top",
    ".interaction-hourglass-sand-bottom",
  ]) {
    assert.equal(value(selector, "animation", reduced), "none");
  }
});
