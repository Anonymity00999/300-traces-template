// Fixed roles and presentation attributes, independent of local font choices,
// rotating stories, names, translated line breaks, timestamps and visitor data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const approved = new URL("./fixtures/reader-appearance.json",import.meta.url);

export async function appearance(page) {
  return page.evaluate(() => {
    const parts = {
      page: ".archive-shell", navigation: ".site-header", language: ".site-header .language-switch",
      sea: ".ocean-cover img", play: ".film-play-poster", skip: ".film-reading-link",
      river: ".trace-river h2", pause: ".river-pause", date: ".period-timeline button.is-active",
      gallery: ".period-image-primary", photo: ".period-image-primary img", text: ".trace-card",
    };
    const out = {};
    for (const [name, selector] of Object.entries(parts)) {
      const element = document.querySelector(selector);
      if (!element) throw new Error("Missing visual element: " + name);
      const css = getComputedStyle(element);
      const props = ["display","color","backgroundColor","fontSize","fontWeight","letterSpacing","borderRadius"];
      if (name === "sea" || name === "photo") props.push("objectFit","objectPosition");
      out[name] = props.map(p=>css[p]).join(" | ");
    }
    return out;
  });
}

export function checkAppearance(actual,width,locale) {
  const expected=JSON.parse(readFileSync(approved,"utf8"))[width+"-"+locale];
  assert.ok(expected,"No reviewed visual reference for "+width+"-"+locale);
  for (const key in actual) {
    assert.equal(actual[key],expected[key],width+" "+locale+" unexpected change in "+key);
  }
}
