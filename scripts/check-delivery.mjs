// Compare compressed transfer sizes, not the size of disk allocation units.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

export function checkBuild(root) {
  const read = name => readFileSync(resolve(root, name));
  const html = read("index.html").toString();
  const scripts = [...new Set([...html.matchAll(/(?:src|href)="\/(assets\/[\w.-]+\.(?:js|css))"/g)].map(m => m[1]))];
  const viewport = html.indexOf('name="viewport"');
  const firstModule = html.indexOf('<script type="module"');
  const hints = [...html.matchAll(/<link rel="preload" as="image"[^>]+>/g)];
  assert.equal(hints.length, 2, "A responsive cover needs two mutually exclusive media queries");
  assert.ok(viewport > 0 && hints.every(m => viewport < m.index && m.index < firstModule));
  assert.ok(html.includes('id="reader-first-clock"') && html.includes('class="startup-clock"'));
  const files = readdirSync(resolve(root,"assets")).filter(n => !n.startsWith("."));
  for (const file of files)
    assert.match(file, /-[\w-]{8}(?:-[0-9a-f]{10})?\.(?:js|css)$/, "Unversioned immutable asset: " + file);
  assert.ok(scripts.some(f => f.endsWith(".js")) && scripts.some(f => f.endsWith(".css")));
  const size = f => gzipSync(read(f), {level: 6}).length;
  const total = ["index.html", ...scripts].reduce((n, f) => n + size(f), 0);
  // The original and archive media are not part of the offline installation.
  const worker = size("reader-sw.js");
  assert.ok(total <= 330 * 1024, "Initial code exceeds 330 KiB gzip: " + total);
  assert.ok(worker <= 16 * 1024, "Offline worker exceeds 16 KiB gzip: " + worker);
  assert.ok(scripts.length <= 9, "Too many render dependencies: " + scripts.length);
  console.log("PASS: reader document and dependencies", scripts.length, total, "bytes gzip; worker", worker);
}

export function checkProfile(device, values) {
  // For the local 4 Mbps / 150 ms profile only. Use medians, never a single fast sample.
  const budget = {
    initialBytes: 650 * 1024, initialImageCount: 3, coverVisible: 2800,
    changeToVisible: 1500, clsOverall: 0.05,
  };
  for (const [name, limit] of Object.entries(budget)) {
    const value = values[name];
    assert.ok(Number.isFinite(value) && value >= 0 && value <= limit,
      device + " " + name + " measured " + value + ", budget " + limit);
  }
}
