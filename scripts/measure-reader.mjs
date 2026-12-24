import { checkProfile } from "./check-delivery.mjs";
import { readerCacheRules, responseCache, checkBaseline, checkImagePairs, checkTraffic, coverTiming, measurementVersion } from "./reader-measurement.mjs";
// Local, manual benchmark for a static reader build. All API calls are simulated.
// Node 24 and the Playwright dependency from npm ci are required.
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile, realpath, mkdtemp, writeFile, readdir } from "node:fs/promises";
import { basename, extname, join, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import assert from "node:assert/strict";

const {
  positionals: [dist = join(import.meta.dirname, "..", "dist"), label = "baseline"],
  values: opts,
} = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    chromium: { type: "boolean" },
    save: { type: "boolean" },
    gate: { type: "boolean" },
    compare: { type: "string" },
    runs: { type: "string", default: "3" },
    mobile: { type: "boolean" },
    metered: { type: "boolean" },
    uncached: { type: "boolean" },
    retina: { type: "boolean" },
  },
});
if (opts.help) {
  console.log(`Measure a local static build using Chrome. Default output is stdout only.
  node scripts/measure-reader.mjs [dist-directory] [run-label] [flags]

Run npm ci and npm run build in the repository first. Node 24 is required.
  --runs=3          Repeat each device profile 1–9 times.
  --mobile          Only test the 390 × 844 mobile view.
  --metered         Test 400 ms latency with the browser's Save-Data hint.
  --uncached        Stress-test with no-store even for versioned images.
  --retina          Use 3× mobile and 2× desktop pixel density.
  --chromium        Use Playwright's locally installed Chromium instead of Chrome.
  --gate            Require three or more runs on both profiles and check the budgets.
  --save            Save a JSON report in a new OS temporary directory.
  --compare=FILE    Compare with a previous JSON report using the same settings.

Examples
  node scripts/measure-reader.mjs dist baseline --save
  node scripts/measure-reader.mjs dist candidate --compare=baseline.json --save

Use the first run's printed JSON path for --compare. Reports contain no audience records.`);
  process.exit(0);
}
const count = Number(opts.runs);
assert(Number.isInteger(count) && count >= 1 && count <= 9, "Use --runs=1 through --runs=9");
assert(/^[a-zA-Z0-9_-]+$/.test(label), "Choose a short alphanumeric label");
if (opts.gate) assert.ok(count >= 3 && !opts.mobile && !opts.metered && !opts.retina, "Check all profiles at least three times");
const root = await realpath(dist);
const release = JSON.parse(await readFile(join(root, "version.json"), "utf8")).releaseId;
const { chromium } = await import("playwright");
const profiles = [
  { device: "mobile", width: 390, height: 844, dpr: opts.retina ? 3 : 2 },
  { device: "desktop", width: 1440, height: 900, dpr: opts.retina ? 2 : 1 },
].slice(0, opts.mobile ? 1 : 2);
const network = {
  offline: false,
  latency: opts.metered ? 400 : 150,
  downloadThroughput: 500000,
  uploadThroughput: 500000,
  connectionType: "cellular4g",
};
const base = opts.compare ? JSON.parse(await readFile(opts.compare, "utf8")) : null;
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".txt": "text/plain",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
};
const stored = new Map();
async function asset(key) {
  if (stored.has(key)) return stored.get(key);
  const path = await realpath(join(root, key));
  if (!path.startsWith(root + sep)) throw Error("Outside dist");
  const raw = await readFile(path),
    ext = extname(key).toLowerCase();
  const compress = /^\.(html|css|js|svg|json|txt)$/.test(ext);
  const body = compress ? gzipSync(raw, { level: 6 }) : raw;
  const obj = { body, raw: raw.length, mime: mime[ext] || "application/octet-stream", compressed: compress };
  stored.set(key, obj);
  return obj;
}
// Keep server-side disk and gzip time out of the critical path where possible.
const bundles = (await readdir(join(root, "assets"))).filter((x) => /^[^.].*\.(css|js)$/.test(x));
await Promise.all(["/index.html", ...bundles.map((x) => "/assets/" + x)].map(asset));
const deployment = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
const imageCache = opts.uncached ? [] : readerCacheRules(deployment.headers);
const requests = [];
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost"),
      path = decodeURIComponent(url.pathname);
    const api = path.startsWith("/api/");
    if (!api && req.method !== "GET") return res.writeHead(405).end();
    const file = api
      ? {
          mime: "application/json",
          body: Buffer.from(
            JSON.stringify(
              path === "/api/site-settings" || path === "/api/atmosphere"
                ? {}
                : { found: false, ids: [], records: [], events: [], items: [], traces: [] },
            ),
          ),
        }
      : await asset(path === "/" ? "/index.html" : path);
    requests.push({ path, method: req.method, api, bytes: file.body.length, gzip: !!file.compressed });
    res
      .writeHead(200, {
        "Cache-Control": responseCache(path, imageCache),
        "Content-Type": file.mime,
        "Content-Length": file.body.length,
        ...(file.compressed ? { "Content-Encoding": "gzip" } : {}),
      })
      .end(file.body);
  } catch {
    res.writeHead(404).end();
  }
});
const browser = await chromium.launch({
  ...(opts.chromium ? {} : { channel: "chrome" }),
  headless: true,
  args: ["--mute-audio", "--disable-background-networking"],
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const version = browser.version();
const report = {
  label,
  release,
  dist: basename(root),
  measurementVersion,
  imageCache,
  browser: opts.chromium ? "chromium" : "chrome",
  saveData: Boolean(opts.metered),
  version,
  count,
  network,
  profiles,
  measurements: [],
  summary: {},
  method:
    "HTTP/1.1 loopback, JS CSS HTML SVG JSON gzip 6, images unchanged. CDP throttling 4,000,000 bits/s each way, " + network.latency + " ms latency, Save-Data " + (opts.metered ? "on" : "off") + ". Cold context per run, HTTP cache and workers disabled. Image response headers " + (opts.uncached ? "forced to no-store" : "from vercel.json for versioned reader paths") + ". Other responses use no-store. Chinese default, standard motion, no CPU throttling. API stubs. Seeded Math.random. Bytes are response body bytes, excluding headers. First viewport ends 700ms after the cover becomes visible. Photo view uses instant scroll to the image layer, then one real change button click. Cover time uses the later of the decoded unobstructed frame and any matching pre-scroll paint from Element Timing or LCP. Photos use Element Timing or a visible loaded frame. LCP and initial CLS measured before scroll, total CLS uses largest session window without recent input.",
};

function monitor(seed) {
  // Preserve random draws while replaying the same sequence on both builds.
  let n = seed >>> 0;
  Math.random = () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296;
  const d = (window.__observe = { elements: [], lcps: [], shifts: [], photos: [], resources: [] });
  performance.setResourceTimingBufferSize(2000);
  const observe = (type, cb) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
    const observer = new PerformanceObserver((list) => list.getEntries().forEach(cb));
    observer.observe({ type, buffered: true });
  };
  observe("element", (e) =>
    d.elements.push({ id: e.identifier, t: e.renderTime || e.startTime, url: e.url }),
  );
  observe("largest-contentful-paint", (e) =>
    d.lcps.push({
      t: e.startTime,
      url: e.url,
      element: e.element?.className || e.element?.tagName || "",
      size: e.size,
    }),
  );
  observe("layout-shift", (e) => {
    if (!e.hadRecentInput) d.shifts.push({
      t: e.startTime,
      value: e.value,
      sources: e.sources?.map(item => item.node?.className || item.node?.nodeName || ""),
    });
  });
  observe("resource", (e) => d.resources.push({ name: e.name, start: e.startTime, end: e.responseEnd }));
  const heroSelector = '.media-entrance[data-cover="true"]';
  const photoSelector = ".period-image-primary img";
  let hero, img;
  function identify() {
    const h = document.querySelector(heroSelector),
      p = document.querySelector(photoSelector);
    if (h && hero !== h) {
      hero = h;
      h.setAttribute("elementtiming", "cover");
    }
    const inside = h?.querySelector("img");
    if (inside && !inside.hasAttribute("elementtiming")) inside.setAttribute("elementtiming", "cover-img");
    if (p && img !== p) {
      img = p;
      p.setAttribute("elementtiming", "photo");
    }
    if (!d.ready && document.querySelector(".archive-shell.is-ready")) d.ready = performance.now();
  }
  new MutationObserver(identify).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "data-cover"],
  });
  document.addEventListener(
    "click",
    (e) => {
      if (e.target.closest?.(".period-image-controls .draw-button")) d.click = performance.now();
    },
    true,
  );
  const visible = (el) => {
    if (!el?.isConnected || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      return false;
    const b = el.getBoundingClientRect();
    const x = (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2;
    const y = (Math.max(0, b.top) + Math.min(innerHeight, b.bottom)) / 2;
    return (
      x > 0 && y > 0 && x < innerWidth && y < innerHeight && el.contains(document.elementFromPoint(x, y))
    );
  };
  const rendered = new Set();
  let checkingCover = false;
  function frame() {
    if (!d.cover && hero && d.ready && !document.querySelector(".startup-screen") && visible(hero)) {
      const css = getComputedStyle(hero).backgroundImage;
      const candidates = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(
        (m) => new URL(m[1], document.baseURI).href,
      );
      const inside = hero.querySelector("img");
      if (inside?.currentSrc) candidates.push(inside.currentSrc);
      const resource = d.resources.findLast((e) => candidates.includes(e.name));
      if (resource && !checkingCover && inside?.complete && inside.naturalWidth) {
        checkingCover = true;
        inside.decode().then(() => requestAnimationFrame(() => {
          if (visible(hero) && inside.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
              inside.currentSrc === resource.name && !document.querySelector(".startup-screen")) {
            d.cover = { url: resource.name, frame: performance.now() };
          }
          checkingCover = false;
        }), () => { checkingCover = false; });
      }
    }
    const url = img?.currentSrc;
    // A placeholder is not the first archive photo. A switch of responsive
    // variants before the click is not a second draw either.
    if (
      d.scroll &&
      url &&
      new URL(url).pathname.startsWith("/period-images/") &&
      (rendered.size === 0 || d.click) &&
      img.complete &&
      img.naturalWidth &&
      !rendered.has(url) &&
      visible(img)
    ) {
      rendered.add(url);
      requestAnimationFrame(() => d.photos.push({ url, frame: performance.now() }));
    }
    if (d.photos.length < 2) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

const round = (n) => (Number.isFinite(n) ? Math.round(n) : null);
const short = (url) => (url ? new URL(url).pathname : "");
function cls(shifts) {
  let max = 0,
    start = -Infinity,
    last = -Infinity,
    score = 0;
  for (const { value, t } of shifts) {
    if (t - last >= 1000 || t - start >= 5000) {
      score = 0;
      start = t;
    }
    score += value;
    last = t;
    max = Math.max(score, max);
  }
  return +max.toFixed(5);
}
async function applyThrottle(cdp) {
  await cdp.send("Network.enable");
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", network);
}

async function sample(profile, index) {
  const { width, height, dpr, device } = profile,
    seed = [377, 1673, 7781][index] ?? 70000 + index;
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: device === "mobile",
    hasTouch: device === "mobile",
    locale: "zh-CN",
    serviceWorkers: "block",
    reducedMotion: "no-preference",
  });
  const blocked = [],
    errors = [],
    responseErrors = [],
    timings = [];
  await context.addInitScript(monitor, seed);
  if (opts.metered) await context.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true } });
  });
  await context.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === origin) return r.continue();
    blocked.push(u.origin);
    return r.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) responseErrors.push([short(r.url()), r.status()]);
  });
  const cdp = await context.newCDPSession(page);
  await applyThrottle(cdp);
  cdp.on("Network.requestWillBeSent", (e) => {
    if (e.request.url.startsWith(origin))
      timings.push({ name: e.request.url, type: e.type, wall: e.wallTime * 1000 });
  });
  const reqIndex = requests.length;
  try {
    await page.goto(origin + "/", { waitUntil: "commit" });
    // Scroll to the reserved region even when its image has no src yet.
    await page.waitForFunction(
      () => window.__observe?.cover && document.querySelector(".period-image-layer"),
      null,
      { timeout: 24000 },
    );
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const d = window.__observe;
      d.scroll = performance.now();
      document.querySelector(".period-image-layer").scrollIntoView({ block: "center", behavior: "instant" });
    });
    await page.waitForFunction(() => window.__observe?.photos.length >= 1, null, { timeout: 18000 });
    await page.waitForTimeout(350);
    await page.locator(".period-image-controls .draw-button").click({ timeout: 10000 });
    await page.waitForFunction(() => window.__observe?.photos.length >= 2, null, { timeout: 18000 });
    await page.waitForTimeout(400);
    const d = await page.evaluate(() => {
      const resources = performance
        .getEntries()
        .filter((r) => ["resource", "navigation"].includes(r.entryType))
        .map((e) => ({
          name: e.name,
          start: e.startTime,
          request: e.requestStart,
          end: e.responseEnd,
          bytes: e.encodedBodySize,
          raw: e.decodedBodySize,
          type: e.initiatorType,
        }));
      return {
        ...window.__observe,
        origin: performance.timeOrigin,
        resources,
        fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
      };
    });
    // Keep separate timing entries for any repeated URL. The two photo
    // samples use the entire run, including requests made after scrolling.
    const resources = new Map();
    for (const resource of d.resources) {
      if (!resources.has(resource.name)) resources.set(resource.name, []);
      resources.get(resource.name).push(resource);
    }
    const data = timings.map((t) => {
      const r = resources.get(t.name)?.shift();
      const start = r?.start ?? t.wall - d.origin;
      const path = short(t.name),
        f = stored.get(path === "/" ? "/index.html" : path);
      return {
        path,
        type: t.type,
        start: round(start),
        beforeScroll: start < d.scroll,
        request: round(r?.request),
        end: round(r?.end),
        bytes: r?.bytes ?? f?.body.length ?? null,
        raw: r?.raw ?? f?.raw ?? null,
      };
    });
    const initial = data.filter((r) => r.beforeScroll);
    const images = initial.filter(
      (r) => r.type === "Image" || /\.(webp|avif|png|jpe?g|svg|ico)$/i.test(r.path),
    );
    const lcp = d.lcps.findLast((e) => e.t < d.scroll);
    const timing = coverTiming({
      cover: d.cover,
      metrics: { scroll: d.scroll },
      render: d.elements,
      lcps: d.lcps,
    });
    const photoInfo = (p, trigger) => {
      const event = d.elements.find((e) => e.id === "photo" && e.url === p.url && e.t >= trigger - 1);
      const r = data.findLast((r) => r.path === short(p.url) && r.start <= p.frame + 1);
      const shown = event?.t ?? p.frame;
      return {
        path: short(p.url),
        requested: r?.start,
        beforeScroll: r?.beforeScroll,
        requestSent: r?.request,
        loaded: r?.end,
        bytes: r?.bytes,
        visible: round(shown),
        delay: round(Math.max(0, shown - trigger)),
        basis: event ? "Element Timing" : "visible frame estimate",
      };
    };
    const first = photoInfo(d.photos[0], d.scroll),
      next = photoInfo(d.photos[1], d.click);
    const metrics = {
      fcp: round(d.fcp),
      lcp: round(lcp?.t),
      ready: round(d.ready),
      coverVisible: timing.visible,
      firstPhotoRequested: first.requested,
      firstPhotoLoaded: first.loaded,
      scroll: round(d.scroll),
      firstPhotoVisible: first.visible,
      scrollToVisible: first.delay,
      changeToVisible: next.delay,
      initialBytes: initial.reduce((n, r) => n + (r.bytes || 0), 0),
      initialImageBytes: images.reduce((n, r) => n + (r.bytes || 0), 0),
      initialImageCount: images.length,
      cls: cls(d.shifts.filter((e) => e.t < d.scroll)),
      clsOverall: cls(d.shifts),
    };
    const coverRequests = requests.slice(reqIndex).filter(r => r.path === short(d.cover.url)).length;
    console.log("Cover requests at the local server", device, index + 1, coverRequests);
    if (opts.gate) assert.equal(coverRequests, 1, "Expected one cover transfer per cold visit");
    const result = {
      coverRequests,
      device,
      index: index + 1,
      seed,
      metrics,
      cover: {
        path: short(d.cover.url),
        frame: round(d.cover.frame),
        basis: timing.basis,
      },
      first,
      next,
      click: round(d.click),
      images,
      lcp: { element: lcp?.element, path: short(lcp?.url) },
      requests: data,
      render: d.elements,
      lcps: d.lcps,
      shifts: d.shifts,
      blocked,
      errors,
      responseErrors,
      apiStubs: requests
        .slice(reqIndex)
        .filter((x) => x.api)
        .map((x) => x.method + " " + x.path),
    };
    checkTraffic(result);
    if (
      !metrics.fcp ||
      !metrics.lcp ||
      !Number.isFinite(first.requested) ||
      !Number.isFinite(next.requested)
    )
      throw Error("Invalid sample " + JSON.stringify({ metrics, errors, responseErrors, first, next }));
    return result;
  } catch (e) {
    const debug = await page
      .evaluate(() => {
        const d = window.__observe;
        return {
          ready: d?.ready,
          cover: d?.cover,
          photos: d?.photos,
          images: d?.resources.filter((x) => /webp|png|jpg|avif/.test(x.name)),
          css: getComputedStyle(document.querySelector(".media-entrance") || document.body).backgroundImage,
          photo: document.querySelector(".period-image-primary img")?.currentSrc,
        };
      })
      .catch(() => null);
    console.error({ device, index, errors, responseErrors, debug });
    throw e;
  } finally {
    await context.close();
  }
}

// The archive may negotiate a width and codec without changing the original.
// Strip the generated suffix only under reader/, keeping the full source stem.
function imageIdentity(path) {
  const clean = decodeURIComponent(new URL(path, "http://localhost").pathname);
  const name = basename(clean).replace(/\.(?:webp|avif|png|jpe?g)$/i, "");
  const archive = clean.startsWith("/period-images/");
  const variant = clean.startsWith(archive ? "/period-images/reader/" : "/media/reader/")
    ? name.match(archive ? /^(.+)-(\d+)-[a-f0-9]{16}$/i : /^(.+)-(\d+)-[a-z0-9]+$/i)
    : null;
  return {
    key: (archive ? "period-images/" : "media/") + (variant?.[1] ?? name),
    width: variant ? Number(variant[2]) : null,
  };
}
function imageSample(row, field) {
  const photo = row[field];
  // A deferred photo may be absent from the initial request list.
  const resource = row.requests.find((r) => r.path === photo.path);
  const requested = photo.requested ?? resource?.start;
  const start = field === "first" ? row.metrics.scroll : field === "next" ? row.click : 0;
  const visible = photo.visible ?? row.metrics.coverVisible;
  return {
    ...imageIdentity(photo.path),
    path: photo.path,
    bytes: photo.bytes ?? resource?.bytes ?? null,
    requested,
    loaded: photo.loaded ?? resource?.end ?? null,
    visible,
    delay: photo.delay ?? visible,
    timing: photo.basis,
    requestFromTriggerMs: requested - start,
    beforeScroll: photo.beforeScroll ?? row.images.some((r) => r.path === photo.path),
  };
}
function compareImages(before, after) {
  return after.measurements.map((current) => {
    const original = before.measurements.find(
      (row) => row.device === current.device && row.seed === current.seed && row.index === current.index,
    );
    assert(original, "No baseline for " + current.device + " run " + current.index);
    const pair = { device: current.device, index: current.index, seed: current.seed };
    for (const field of ["cover", "first", "next"]) {
      const baseline = imageSample(original, field);
      const candidate = imageSample(current, field);
      const sameSource = baseline.key === candidate.key;
      pair[field] = {
        sameSource,
        baseline,
        candidate,
        deltaBytes:
          sameSource && baseline.bytes !== null && candidate.bytes !== null
            ? candidate.bytes - baseline.bytes
            : null,
        deltaVisibleMs: sameSource ? candidate.visible - baseline.visible : null,
        deltaDelayMs: sameSource ? candidate.delay - baseline.delay : null,
      };
    }
    return pair;
  });
}
function printPair(row) {
  const cells = ["cover", "first", "next"].map((field) => {
    const { sameSource, baseline: a, candidate: b } = row[field];
    if (!sameSource) return field + " UNPAIRED " + a.key + " → " + b.key;
    const stage =
      field === "first"
        ? " (" + [a, b].map((x) => (x.beforeScroll ? "pre-scroll" : "post-scroll")).join(" → ") + ")"
        : "";
    return (
      field +
      " " +
      a.key +
      " " +
      a.bytes +
      " → " +
      b.bytes +
      " B, " +
      a.delay +
      " → " +
      b.delay +
      " ms" +
      stage
    );
  });
  console.log("Pair", row.device, row.index, cells.join(" | "));
}

const median = (list) => {
  const a = [...list].sort((x, y) => x - y),
    m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
try {
  if (opts.compare) checkBaseline(base, report);
  for (let i = 0; i < count; i++)
    for (const profile of profiles) {
      const x = await sample(profile, i);
      report.measurements.push(x);
      console.log(
        x.device,
        x.index,
        JSON.stringify(x.metrics),
        x.cover.basis,
        x.first.basis,
        x.next.basis,
        x.first.path,
        "->",
        x.next.path,
      );
      console.log("Initial images", x.images.map((img) => img.path + " " + img.bytes + " B").join(" | "));
    }
  for (const { device } of profiles) {
    const data = report.measurements.filter((x) => x.device === device);
    const summary = Object.fromEntries(
      Object.keys(data[0].metrics).map((k) => [k, median(data.map((x) => x.metrics[k]))]),
    );
    report.summary[device] = summary;
    console.log("Median", device, JSON.stringify(summary));
  }
  if (base) {
    report.comparedTo = { label: base.label, release: base.release, version: base.version };
    report.imagePairs = compareImages(base, report);
    report.drawsMatched = report.imagePairs.every((row) => row.first.sameSource && row.next.sameSource);
    report.coversMatched = report.imagePairs.every((row) => row.cover.sameSource);
    report.imagePairs.forEach(printPair);
    checkImagePairs(report.imagePairs);
    report.delta = {};
    for (const { device } of profiles) {
      const diff = {};
      for (const [metric, value] of Object.entries(report.summary[device])) {
        const previous = base.summary[device][metric];
        assert.ok(Number.isFinite(previous) && Number.isFinite(value), "Invalid comparison metric " + metric);
        diff[metric] = +(value - previous).toFixed(5);
      }
      report.delta[device] = diff;
      console.log("Delta", device, JSON.stringify(diff));
    }
  }
  if (opts.gate) for (const {device} of profiles) checkProfile(device, report.summary[device]);
  if (opts.save) {
    const output = await mkdtemp(join(tmpdir(), "reader-measure-"));
    await writeFile(join(output, label + ".json"), JSON.stringify(report, null, 2) + "\n");
    console.log("Report", join(output, label + ".json"));
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
