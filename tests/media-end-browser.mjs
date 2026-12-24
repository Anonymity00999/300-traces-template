// Usage: node tests/media-end-browser.mjs [path-to-built-site]
// Offline integration test. No recordings, remote players, or reader data are used.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { serve } from "./serve-build.mjs";

const a = "media-check-local-00001", b = "media-check-local-00002";
const passKey = "trace-archive-passport-v1", prefix = "trace-archive-personal-v3:";
const id = "hpr4596-2026-03-16", audioKey = "audio-" + id, filmKey = "film-main";
const flag = key => "played-v1-" + key;
const filmOrigin = "https://player.vimeo.com";
const frameFixture = `<!doctype html><script>
  window.queries = 0;
  window.addEventListener("message", e => {
    if (e.source !== parent) return;
    const m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
    if (m.method === "ping") parent.postMessage({event:"ready"}, e.origin);
    if (m.method === "getPlayed") window.queries++;
  });
</script>`;
function mockMedia({a, passKey}) {
  if (window !== top) return;
  localStorage.setItem("trace-archive-locale-v1", "en");
  if (!localStorage.getItem(passKey)) localStorage.setItem(passKey, a);
  window.addEventListener("message", event => {
    if (event.data?.fixtureAck) window.fixtureAck = event.data.fixtureAck;
  });
  Object.defineProperties(HTMLMediaElement.prototype, {
    src: { get() { return this.dataset.testSource || ""; }, set(v) { this.dataset.testSource = v; } },
    currentSrc: { get() { return this.fixture?.stale ? "https://stale.invalid/" : this.src; } },
    hasAttribute: { value(name) { return name === "src" ? !!this.src : Element.prototype.hasAttribute.call(this, name); } },
    removeAttribute: { value(name) {
      if (name === "src") delete this.dataset.testSource;
      Element.prototype.removeAttribute.call(this,name);
    } },
    paused: { get() { return !this.active; } },
    duration: { get() { return 60; } },
    ended: { get() { return this.fixture?.ended === true; } },
    readyState: { get() { return this.active ? 4 : 0; } },
    error: { get() { return this.fixture?.error ? {code:2} : null; } },
    seeking: { get() { return !!this.fixture?.seeking; } },
    played: { get() {
      const ranges = this.fixture?.ranges || [];
      return {length:ranges.length, start:i => ranges[i][0], end:i => ranges[i][1]};
    } },
    play: { value() { this.active = true; this.fixture = {}; return Promise.resolve(); } },
    pause: { value() { this.active = false; } },
    load: { value() { this.active = false; this.fixture = {}; } },
  });
}

const {server, origin} = await serve(process.argv[2] || "dist");
let browser;
try {
  browser = await chromium.launch({channel:"chrome",headless:true,args:[
    "--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  ]});
  const p = await browser.newPage({locale:"en-US",serviceWorkers:"block",reducedMotion:"reduce"});
  p.setDefaultTimeout(10000);
  const errors = [], mediaRequests = [];
  p.on("pageerror", error => errors.push(error.message));
  await p.route("**/*", route => {
    const req = route.request(), u = new URL(req.url());
    if (req.resourceType() === "media" || /\.(?:mp[34]|m4a|ogg|webm|wav|m3u8)$/i.test(u.pathname)) {
      mediaRequests.push(req.resourceType());
      return route.abort();
    }
    if (u.origin === filmOrigin && req.resourceType() === "document")
      return route.fulfill({contentType:"text/html",body:frameFixture});
    if (u.origin !== origin) return route.abort();
    if (u.pathname.startsWith("/api/")) return route.fulfill({json:{found:false,ids:[],items:[],readingTime:{}}});
    return route.continue();
  });
  await p.addInitScript(mockMedia, {a, passKey});
  const card = p.locator('[data-audio-id="' + id + '"]');
  const native = p.locator("audio.period-sound-continuity-player");
  const filmBadge = p.locator(".film-played-through");
  const audioBadge = card.locator(".playback-confirmed");
  const ids = pass => p.evaluate(key => JSON.parse(localStorage.getItem(key))?.browsingData?.ids || [], prefix+pass);
  const opened = (pass, item) => p.waitForFunction(({key,item}) =>
    JSON.parse(localStorage.getItem(key))?.browsingData?.ids?.includes(item), {key:prefix+pass,item});
  const settle = () => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  async function check(pass, key, expected, message) {
    const badge = key === filmKey ? filmBadge : audioBadge;
    if (expected) {
      await opened(pass,flag(key));
      await badge.waitFor({state:"visible"});
    }
    await settle();
    assert.equal((await ids(pass)).filter(v => v === flag(key)).length, Number(expected), message + " – persisted state");
    assert.equal(await badge.count(), Number(expected), message + " – reader badge");
  }
  async function boot(pass) {
    if (p.url() === "about:blank") await p.goto(origin);
    else {
      await p.evaluate(([key,pass]) => localStorage.setItem(key, pass), [passKey,pass]);
      await p.reload();
    }
    await p.locator(".archive-shell.is-ready").waitFor();
    await p.waitForFunction(({key,pass}) => JSON.parse(localStorage.getItem(key))?.userCode === pass, {key:prefix+pass,pass});
    await p.locator("#date-tab-2026-03-16").click();
    await card.waitFor();
  }
  await boot(a);
  await p.locator(".film-play-poster").click();
  await p.locator(".media-frame-ready iframe").waitFor();
  const frame = await (await p.locator(".media-frame iframe").elementHandle()).contentFrame();
  assert.equal(new URL(frame.url()).origin, filmOrigin);
  let marker = 0;
  async function send(message) {
    // A second post from the same frame is an ordering barrier for negative cases.
    await frame.evaluate(({message,origin,n}) => {
      parent.postMessage(message,origin);
      parent.postMessage({fixtureAck:n},origin);
    }, {message,origin,n:++marker});
    await p.waitForFunction(n => window.fixtureAck === n, marker);
  }
  const end = {event:"ended",data:{duration:244}};
  const full = {method:"getPlayed",value:[[0,90],[90,244]]};
  async function playThrough(n) {
    await send({event:"play"});
    await opened(a,filmKey);
    await send(end);
    await frame.waitForFunction(n => window.queries === n, n);
  }
  await send(end);
  await send(full);
  await check(a,filmKey,false,"No film start");
  await playThrough(1);
  for (const badOrigin of [true,false]) {
    await p.evaluate(({badOrigin,filmOrigin,full}) => {
      window.dispatchEvent(new MessageEvent("message", {
        source:badOrigin ? document.querySelector(".media-frame iframe").contentWindow : window,
        origin:badOrigin ? "https://other.invalid" : filmOrigin, data:full,
      }));
    }, {badOrigin,filmOrigin,full});
    await check(a,filmKey,false,badOrigin ? "Foreign origin" : "Wrong frame");
  }
  await send({method:"getPlayed",value:[[240,244]]});
  await send(full);
  await check(a,filmKey,false,"Skipped film and unsolicited late answer");
  await playThrough(2);
  await send({method:"getPlayed",value:[[0,75],[76,244]]});
  await check(a,filmKey,false,"Gap in film coverage");
  await playThrough(3);
  await send({event:"error",method:"getPlayed"});
  await send(full);
  await check(a,filmKey,false,"Errored coverage query");
  await playThrough(4);
  await send(full);
  await check(a,filmKey,true,"Full film");
  await send(end);
  await send(full);
  await check(a,filmKey,true,"Duplicate film events");
  assert.equal(await frame.evaluate(() => window.queries),4);
  await playThrough(5);
  await send(full);
  await check(a,filmKey,true,"Replayed film");
  console.log("PASS Vimeo fixture: ready, play, ended, getPlayed, origin/source, skip, gap, late/duplicate events");

  async function startAudio(pass) {
    const button = card.locator(".period-sound-play");
    if (pass === a && !(await ids(pass)).includes(audioKey)) {
      await button.scrollIntoViewIfNeeded();
      await settle();
      await button.click();
    } else {
      await button.press("Enter");
    }
    await native.evaluate(el => {
      if (!el.src || el.paused) throw Error("No active fixture source: paused="+el.paused+" source="+Boolean(el.src));
      el.dispatchEvent(new Event("playing"));
    });
    await opened(pass,audioKey);
  }
  const finishAudio = options => native.evaluate((el,opts) => {
    el.fixture = {ended:true,ranges:[[0,60]],...opts};
    el.active = false;
    el.dispatchEvent(new Event("ended"));
  }, options);
  await startAudio(a);
  for (const opts of [{ranges:[[59,60]]},{ranges:[[0,20],[21,60]]},{ranges:[]},
    {stale:true},{error:true},{seeking:true},{ended:false}]) {
    await native.evaluate(el => {
      el.fixture = {};
      el.active = true;
      el.dispatchEvent(new Event("playing"));
    });
    await finishAudio(opts);
    await check(a,audioKey,false,"Rejected audio ending "+JSON.stringify(opts));
  }
  await startAudio(a);
  await finishAudio({ranges:[[0,20],[20,60]]});
  await check(a,audioKey,true,"Full audio");
  await finishAudio({});
  await check(a,audioKey,true,"Duplicate audio ending");
  await startAudio(a);
  await finishAudio({});
  await check(a,audioKey,true,"Replayed audio");
  console.log("PASS native fixture: playing, played, ended, source, skip, gap, errors, duplicate events");

  await boot(a);
  await check(a,filmKey,true,"Film on reload");
  await check(a,audioKey,true,"Audio on reload");
  const before = await ids(a);
  await boot(b);
  assert.deepEqual((await ids(b)).filter(v => v === filmKey || v === audioKey || v.startsWith("played-v1-")),[]);
  await startAudio(b);
  await finishAudio({ranges:[[58,60]]});
  await check(b,audioKey,false,"Separate pass opening");
  await check(b,filmKey,false,"Separate pass film");
  await boot(a);
  await check(a,filmKey,true,"Restored first pass film");
  await check(a,audioKey,true,"Restored first pass audio");
  assert.deepEqual(await ids(a),before);
  assert.deepEqual((await ids(b)).filter(v => v.startsWith("played-v1-")),[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(mediaRequests,[]);
  console.log("PASS reload, isolation A/B/A, local flags and badges; no media requests or playback");
} finally {
  await browser?.close();
  server.close();
}
