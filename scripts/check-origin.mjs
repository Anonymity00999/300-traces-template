// Run from a trusted machine, separately from the website. Node 24, no dependencies.
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const sha = value => createHash("sha256").update(value).digest("hex");
const fingerprint = /^[a-f0-9]{64}$/;
const day = 86400000;
const dnsTypes = { A: 1, NS: 2, AAAA: 28, HTTPS: 65 };
const resolvers = ["https://dns.google/resolve", "https://cloudflare-dns.com/dns-query"];
const cleanName = value => value.toLowerCase().replace(/\.$/, "");
const same = (a, b) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());
const issue = (level, check, reason) => ({ level, check, reason });
const fail = (check, reason) => issue("alert", check, reason);
const gap = (check, reason) => issue("incomplete", check, reason);
const certificateError = /^(ERR_TLS_|CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|ERR_SSL_|INVALID_CA)/;
const limit = 3 * 1024 * 1024;
// A resumed TLS session may omit the peer certificate. Reuse live sockets,
// but require a full, authenticated handshake for each new TLS connection.
const tlsAgent = new https.Agent({ keepAlive: true, maxCachedSessions: 0, maxSockets: 5, timeout: 6000 });

function validate(b) {
  assert.ok(typeof b.host === "string" && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(b.host));
  for (const list of [b.ns, b.ipv4, b.ipv6]) assert.ok(Array.isArray(list) && list.every(v => typeof v === "string"));
  assert.ok(b.ns.length && b.ipv4.length && fingerprint.test(b.settings));
  assert.ok(/^[a-z0-9-]{1,64}$/.test(b.release) && /^dpl_[a-zA-Z0-9]+$/.test(b.deployment));
  for (const key of ["/", "/reader-sw.js", "/version.json"]) assert.ok(b.files[key]);
  for (const [path, hash] of Object.entries(b.files)) {
    assert.ok(/^\/(?!\/)[a-zA-Z0-9_./-]*$/.test(path) && !path.includes("..") && !path.startsWith("/api/"));
    assert.ok(fingerprint.test(hash));
  }
}

// Only fixed, locally approved URLs. Never follow redirects, execute responses,
// forward cookies or include returned content or destinations in a report.
function request(url, accept = "*/*", deadline) {
  const driver = url.startsWith("https:") ? https : http;
  return new Promise((done, reject) => {
    const req = driver.get(url, {
      agent: driver === https ? tlsAgent : undefined,
      rejectUnauthorized: true, signal: AbortSignal.any([deadline, AbortSignal.timeout(9500)]),
      headers: { Accept: accept, "Accept-Encoding": "gzip", "Cache-Control": "no-cache" },
    }, response => {
      const { headers, statusCode: status, socket } = response;
      const expiry = driver === https ? Date.parse(socket.getPeerCertificate().valid_to) : null;
      const buffers = [];
      let size = 0;
      response.on("error", reject);
      response.on("data", part => {
        size += part.length;
        if (size > limit) response.destroy(Object.assign(new Error(), { code: "LIMIT" }));
        else buffers.push(part);
      });
      response.on("end", () => {
        try {
          const data = Buffer.concat(buffers);
          const bytes = headers["content-encoding"] === "gzip" ? gunzipSync(data, { maxOutputLength: limit }) : data;
          done({ headers, status, expiry, bytes, size });
        } catch { reject(Object.assign(new Error(), { code: "DECODE" })); }
      });
    });
    req.on("error", reject);
  });
}

async function retry(fn, deadline) {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fn();
      if (!(result.status >= 500) || attempt === 2) return result;
    } catch (error) {
      if (deadline.aborted || attempt === 2 || certificateError.test(error.code) || error.code === "LIMIT") throw error;
    }
    await new Promise(r => setTimeout(r, (attempt + 1) * 500));
  }
}

export function dnsCheck(base, type, data, check) {
  if (data.Status === 3) return fail(check, "domain-not-found");
  const q = data.Question?.[0];
  if (data.Status !== 0 || data.TC || q?.type !== dnsTypes[type] || cleanName(q.name) !== base.host)
    return gap(check, "unverified-dns-answer");
  const entries = (data.Answer ?? []).filter(row => cleanName(row.name) === base.host);
  if (entries.some(row => row.type === 5 || row.type === 39)) return fail(check, "new-alias");
  const actual = entries.filter(row => row.type === dnsTypes[type]).map(row => cleanName(row.data));
  const expected = { NS: base.ns, A: base.ipv4, AAAA: base.ipv6, HTTPS: [] }[type];
  if (!same(actual, expected)) return fail(check, "dns-changed");
}

export function webCheck(base, path, response, now = Date.now()) {
  const { headers, status, expiry, bytes } = response;
  if (status >= 500 || status === 429) return gap(path, "http-" + status);
  if (path === "http") {
    if (![301,302,307,308].includes(status) || headers.location !== "https://" + base.host + "/")
      return fail(path, "unsafe-http-upgrade");
    return;
  }
  if (status >= 300 && status < 400 || headers.refresh) return fail(path, "unexpected-redirect");
  if (status !== 200) return gap(path, "http-" + status);
  if (!Number.isFinite(expiry)) return gap(path, "certificate-unavailable");
  if (expiry <= now) return fail(path, "invalid-tls");
  if (path === "/api/site-settings") {
    let json;
    try { json = JSON.parse(bytes); } catch { return fail(path, "settings-invalid"); }
    if (sha(JSON.stringify(json)) !== base.settings) return fail(path, "settings-changed");
  } else if (sha(bytes) !== base.files[path]) return fail(path, "content-changed");
  if (path === "/") {
    if (!/^text\/html\b/i.test(headers["content-type"])) return fail(path, "content-type");
    const seconds = headers["strict-transport-security"]?.match(/(?:^|;)\s*max-age=(\d+)/i)?.[1];
    if (!(Number(seconds) >= 86400)) return fail(path, "hsts-weakened");
    if (expiry - now < 14 * day) return issue("warning", path, "tls-expiring");
  }
}

export function localCheck(base, addresses) {
  if (!addresses.length) return gap("local", "no-answer");
  const allowed = [...base.ipv4, ...base.ipv6];
  if (addresses.some(addr => !allowed.includes(addr))) return fail("local", "local-resolution-differs");
}

async function localLookup(host) {
  let timer;
  try {
    const result = await Promise.race([
      lookup(host, { all: true }),
      new Promise((_, reject) => { timer = setTimeout(reject, 8000); }),
    ]);
    return result.map(entry => entry.address);
  } finally { clearTimeout(timer); }
}

export async function inspect(base, { get = request, addresses = localLookup } = {}) {
  validate(base);
  const issues = [], tasks = [];
  const deadline = AbortSignal.timeout(75000);
  let transfer = 0, validUntil = null;
  function enqueue(check, run, external = false) {
    tasks.push(async () => {
      try {
        deadline.throwIfAborted();
        const result = await run();
        if (result) issues.push(result);
      } catch (err) {
        if (!external && certificateError.test(err?.code)) issues.push(fail(check, "tls-verification-failed"));
        else if (!external && err?.code === "LIMIT") issues.push(fail(check, "response-too-large"));
        else issues.push(gap(check, "cannot-verify"));
      }
    });
  }
  const origin = "https://" + base.host;
  for (const path of ["/", "http", "/api/site-settings", ...Object.keys(base.files).filter(p => p !== "/")]) {
    enqueue(path, async () => {
      const result = await retry(() => get(path === "http" ? "http://" + base.host + "/" : origin + path, "*/*", deadline), deadline);
      if (path === "/" && Number.isFinite(result.expiry)) validUntil = new Date(result.expiry).toISOString();
      transfer += result.size;
      return webCheck(base, path, result);
    });
  }
  enqueue("local", async () => localCheck(base, await addresses(base.host)), true);
  for (const resolver of resolvers) for (const type of Object.keys(dnsTypes)) {
    const check = new URL(resolver).hostname + "/" + type;
    enqueue(check, async () => {
      const url = resolver + "?name=" + base.host + "&type=" + type;
      const result = await retry(() => get(url, "application/dns-json", deadline), deadline);
      if (result.status !== 200) return gap(check, "resolver-unavailable");
      return dnsCheck(base, type, JSON.parse(result.bytes), check);
    }, true);
  }
  // Keep resolver checks running even if the website stops responding.
  tasks.unshift(...tasks.splice(-9));
  const checks = tasks.length;
  await Promise.all(Array.from({ length: 5 }, async () => { while (tasks.length) await tasks.shift()(); }));
  issues.sort((a, b) => a.check.localeCompare(b.check));
  const status = ["alert", "incomplete", "warning"].find(s => issues.some(i => i.level === s)) ?? "ok";
  return { at: new Date().toISOString(), release: base.release, status, checks, validUntil, transfer, issues };
}

// Preserve a short, private record. Only meaningful changes need attention.
// An incomplete check can never clear a previously observed alert.
export function transition(previous, report) {
  const prior = previous?.last;
  const unresolved = report.status === "incomplete" && (prior?.status === "alert" || previous?.unresolved === true);
  const repeats = prior?.status === report.status && JSON.stringify(prior.issues) === JSON.stringify(report.issues);
  const event = report.status === "ok" ? (prior && prior.status !== "ok" ? "recovered" : "quiet")
    : !repeats ? "new" : "ongoing";
  return { last: report, event, unresolved, history: [...(previous?.history ?? []),
    { at: report.at, status: report.status, checks: report.checks, event }].slice(-336) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [, , source, state] = process.argv;
    const file = state && resolve(state);
    if (!source || !file || file === resolve(source) || file === fileURLToPath(import.meta.url))
      throw new Error("Provide a baseline and a separate status file");
    const report = await inspect(JSON.parse(readFileSync(source)));
    const previous = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
    const next = transition(previous, report);
    const tmp = file + "." + process.pid + ".tmp";
    writeFileSync(tmp, JSON.stringify(next) + "\n", { flag:"wx", mode:0o600 });
    renameSync(tmp, file);
    console.log(JSON.stringify({ ...report, event: next.event, unresolved: next.unresolved }));
    process.exitCode = { ok:0, alert:2, incomplete:3, warning:4 }[report.status];
  } catch {
    console.error('{"status":"incomplete","reason":"check-runtime-or-baseline"}');
    process.exitCode = 3;
  }
}
