import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { scratchFilmSources } from "../app/data/scratch-films.ts";

const main = '// keep metadata\r\nexport const MAIN_VIMEO_URL = "https://vimeo.com/123";\r\nexport const MAIN_BILIBILI_URL = "";\r\n';
const extras = `export const SCRATCH_FILMS_ENABLED = true;
export const SCRATCH_FILMS: readonly ScratchFilm[] = [
  { id: "film-two", titleZh: "二", titleEn: "Two", kind: "external", vimeoUrl: "", url: "" },
  {
    id: "film-one",
    titleZh: "一",
    titleEn: "One",
    kind: "external",
    url: "",
    vimeoUrl: "",
  },
];
// Preserve this other URL: https://example.org/
`;
const id = "BV1xx411c7mD";
const video = "https://www.bilibili.com/video/" + id;

// macOS on exFAT may pair each file with an AppleDouble metadata file.
// Ignore only the two known sidecars. Unexpected temporary files still fail.
function assertOnlySources(data) {
  const names = ["film-entrance.ts", "scratch-films.ts"];
  const sidecars = new Set(names.map(name => "._" + name));
  assert.deepEqual(fs.readdirSync(data).filter(name => !sidecars.has(name)).sort(), names);
}

// Run a copy in an isolated project, never the working website or its real links.
function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), "video-fixture-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = join(root, "app", "data");
  const script = join(root, "scripts", "videos.mjs");
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(join(root, "scripts"));
  fs.copyFileSync(new URL("../scripts/videos.mjs", import.meta.url), script);
  const files = ["film-entrance.ts", "scratch-films.ts"].map(name => join(data, name));
  fs.writeFileSync(files[0], main);
  fs.writeFileSync(files[1], extras);
  const read = () => files.map(file => fs.readFileSync(file, "utf8"));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: data, encoding: "utf8" });
  return { data, files, read, run };
}

test("lists all six slots from any directory and previews without writing", t => {
  const { run, read, data } = fixture(t);
  const status = run();
  assert.equal(status.status, 0, status.stderr);
  assert.match(status.stdout, /https:\/\/vimeo\.com\/123/);
  assert.equal(status.stdout.match(/未设置/g)?.length, 5);
  for (const flag of ["--main", "--vimeo", "--one", "--two", "--one-vimeo", "--two-vimeo"])
    assert.ok(status.stdout.includes(`(${flag})`));
  const preview = run("--main", video, "--dry-run", "--two", id, "--one-vimeo", "https://vimeo.com/789/");
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /仅预览/);
  assert.equal(preview.stdout.split(video).length, 3);
  assert.match(preview.stdout, /→ https:\/\/vimeo\.com\/789\n/);
  assert.deepEqual(read(), [main, extras]);
  assertOnlySources(data);
});

test("changing or clearing a Vimeo source preserves the other film and both Bilibili parts", t => {
  const { run, read } = fixture(t);
  const one = "https://vimeo.com/777";
  const two = "https://vimeo.com/888";
  const result = run("--two-vimeo", two + "/", "--one", id + "?p=2", "--two", id + "?p=3");
  assert.equal(result.status, 0, result.stderr);
  const parts = extras.replace('url: ""', `url: "${video}/?p=3"`).replace('url: ""', `url: "${video}/?p=2"`);
  const onlyTwo = parts.replace('vimeoUrl: ""', `vimeoUrl: "${two}"`);
  assert.deepEqual(read(), [main, onlyTwo]);
  assert.equal(run("--one-vimeo", one).status, 0);
  const both = onlyTwo.replace('vimeoUrl: ""', `vimeoUrl: "${one}"`);
  assert.deepEqual(read(), [main, both]);
  assert.equal(run("--one-vimeo", "").status, 0);
  assert.deepEqual(read(), [main, onlyTwo]);
});

test("scratch viewing and export share the locale default and a validated fallback", () => {
  const url = video + "/?p=3";
  const vimeoUrl = "https://vimeo.com/777";
  const both = { url, vimeoUrl };
  assert.deepEqual(scratchFilmSources(both, "en"), [
    { route: "vimeo", platform: "Vimeo", sourceUrl: vimeoUrl },
    { route: "bilibili", platform: "Bilibili", sourceUrl: url },
  ]);
  assert.deepEqual(scratchFilmSources(both, "zh"), [
    { route: "bilibili", platform: "哔哩哔哩", sourceUrl: url },
    { route: "vimeo", platform: "Vimeo", sourceUrl: vimeoUrl },
  ]);
  for (const locale of ["en", "zh"]) {
    const links = (film) => scratchFilmSources(film, locale).map((source) => source.sourceUrl);
    assert.deepEqual(links({ url }), [url]);
    assert.deepEqual(links({ url: "", vimeoUrl: vimeoUrl + "/" }), [vimeoUrl]);
    assert.deepEqual(links({ url: "", vimeoUrl: "" }), []);
    assert.deepEqual(links({ url: url + "&share=1", vimeoUrl: vimeoUrl + "/PRIVATE" }), []);
    assert.deepEqual(links({ url, vimeoUrl: vimeoUrl + "?key=PRIVATE" }), [url]);
  }
});

test("updates by ID, normalizes HTTPS addresses, and preserves unrelated bytes", t => {
  const { run, read, files, data } = fixture(t);
  const other = "BV17x411w7KC";
  const result = run("--two", "www.bilibili.com/video/" + other, "--one", id,
    "--vimeo", "https://vimeo.com/456/", "--main", video.replace("www.", "") + "/");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(read(), [
    main.replace("/123", "/456").replace('= ""', `= "${video}"`),
    extras.replace('url: ""', `url: "${video.replace(id, other)}"`).replace('url: ""', `url: "${video}"`),
  ]);
  const inodes = files.map(file => fs.statSync(file).ino);
  assert.equal(run("--main", video).status, 0);
  assert.deepEqual(files.map(file => fs.statSync(file).ino), inodes, "No-op must not replace files");
  assertOnlySources(data);
});

test("keeps three distinct part numbers when the film and extras share one BV", t => {
  const { run, read } = fixture(t);
  const result = run("--main", video + "/?p=1", "--one", id + "?p=2", "--two", video + "?p=3");
  assert.equal(result.status, 0, result.stderr);
  const [film, choices] = read();
  assert.ok(film.includes(video + "/?p=1"));
  assert.ok(choices.indexOf(video + "/?p=3") >= 0);
  assert.ok(choices.indexOf(video + "/?p=2") > choices.indexOf(video + "/?p=3"));
  assert.equal(run().status, 0);
});

test("rejects malformed, private and tracking URLs before changing any slot", t => {
  const { run, read } = fixture(t);
  for (const args of [
    ["--one", "http://www.bilibili.com/video/" + id],
    ["--one", "https://www.bilibili.com.example.org/video/" + id],
    ["--one", "https://name:PRIVATE@www.bilibili.com/video/" + id],
    ["--one", video + "?token=PRIVATE"], ["--one", video + "#PRIVATE"],
    ["--one", video + "?p=0"], ["--two", video + "?p=2&share_source=copy_web"],
    ["--two", video + "?p=1&p=2"], ["--one", video + "?p=-1"], ["--one", video + "?p=2.5"],
    ["--two", video + "/extra"], ["--two", "BVshort"], ["--two", "https://b23.tv/PRIVATE"],
    ["--vimeo", "https://vimeo.com/123/PRIVATE"], ["--vimeo", "https://vimeo.com/123?key=PRIVATE"],
    ["--vimeo", "https://vimeo.com.evil.test/123"], ["--vimeo", video],
    ["--one-vimeo", "https://vimeo.com/0"], ["--one-vimeo", "https://vimeo.com/123/PRIVATE"],
    ["--two-vimeo", "https://vimeo.com/123?token=PRIVATE"], ["--two-vimeo", "http://vimeo.com/123"],
    ["--one-vimeo", video], ["--two-vimeo"], ["--one-vimeo", "" , "--one-vimeo", ""],
    ["--main", id], ["--other", "PRIVATE"], ["--one"], ["--dry-run", "--dry-run"],
  ]) {
    const result = run("--main", id, ...args);
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
    assert.deepEqual(read(), [main, extras]);
  }
});

test("refuses ambiguous source, unsafe stored URLs, and concurrent writers", t => {
  const { run, read, files, data } = fixture(t);
  const attempt = () => run("--main", id, "--one", id);
  for (const value of [
    extras.replace("film-one", "film-two"), extras + extras,
    extras.replace('url: ""', 'url: "https://PRIVATE@example.org/"'),
    extras.replace('vimeoUrl: ""', 'vimeoUrl: "https://vimeo.com/123/PRIVATE"'),
    extras.replace('vimeoUrl: "",', ""),
  ]) {
    fs.writeFileSync(files[1], value);
    const result = attempt();
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE/);
    assert.deepEqual(read(), [main, value]);
  }
  fs.writeFileSync(files[1], extras);
  fs.mkdirSync(join(data, ".videos-update"));
  assert.equal(attempt().status, 1);
  assert.deepEqual(read(), [main, extras]);
  assert.ok(fs.existsSync(join(data, ".videos-update")));
});
