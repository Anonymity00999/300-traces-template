// Run on the network you want to measure. Read only the public reader.
// Never collect an IP, request identifier, cookie or any private API response.
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import images from "../app/data/reader-images.json" with { type: "json" };

const value=process.argv[2];
const site=new URL(value);
assert.ok(site.protocol==="https:" && site.origin + "/" === site.href,"Pass only an HTTPS site origin");
async function inspect(path) {
  const url = new URL(path,site);
  assert.ok(url.origin === site.origin && !url.search && !url.hash);
  const start=performance.now();
  const response=await fetch(url, {signal:AbortSignal.timeout(25000),redirect:"error",credentials:"omit"});
  const wait=Math.round(performance.now()-start);
  assert.equal(response.status,200, path+" returned "+response.status);
  const bytes=Buffer.from(await response.arrayBuffer());
  const end=Math.round(performance.now()-start);
  const h=response.headers;
  const edge=h.get("x-vercel-id")?.match(/^([a-z]{3}\d+)::/)?.[1] || "unknown";
  console.log(JSON.stringify({path,edge,cache:h.get("x-vercel-cache"),headersMs:wait,completeMs:end,decodedBytes:bytes.length,policy:h.get("cache-control")}));
  return {bytes,policy:h.get("cache-control") || ""};
}
// Read the literal manifest as data. Never run code downloaded by this probe.
const home=await inspect("/");
assert.doesNotMatch(home.policy,/immutable/);
const path=home.bytes.toString().match(/src="(\/assets\/main-[\w-]+\.js)"/)?.[1];
assert.ok(path,"No versioned main script in home page");
const version=JSON.parse((await inspect("/version.json")).bytes.toString());
assert.ok(path.endsWith("-"+version.sourceHash.slice(0,10)+".js"));
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const worker=await inspect("/reader-sw.js");
assert.ok(!worker.policy.includes("immutable") && worker.policy.includes("no-cache"));
const literal = worker.bytes.toString().split("\n").find(line => line.startsWith("const reader = "));
assert.ok(literal?.endsWith(";"), "No offline manifest in worker");
const reader = JSON.parse(literal.slice("const reader = ".length, -1));
assert.equal(reader.html === home.bytes.toString(), true, "Online and offline documents differ");
const files = [...new Set([...reader.html.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)]
  .map(m => m[1]))].sort();
assert.ok(files.includes(path) && files.length <= 9 && files.some(f => f.endsWith(".css")));
assert.deepEqual(Object.keys(reader.assets).sort(), files, "Offline asset set is incomplete");
for (const file of files) {
  const asset=await inspect(file);
  assert.ok(asset.policy.includes("immutable"), "Unexpected cache policy: " + file);
  const digest="sha256-"+createHash("sha256").update(asset.bytes).digest("base64");
  assert.equal(digest, reader.assets[file], "Worker integrity mismatch: " + file);
}
const photo=images.covers.mobile[0].url;
const cold=await inspect(photo);
const repeat=await inspect(photo);
assert.ok(cold.policy.includes("immutable") && repeat.policy.includes("immutable"));
assert.equal(hash(cold.bytes),version.sourceFiles["public"+photo]);
assert.equal(hash(cold.bytes),hash(repeat.bytes));
console.log("PASS: release",version.releaseId,"matching online/offline HTML,",files.length,"verified dependencies and two identical mobile covers");
