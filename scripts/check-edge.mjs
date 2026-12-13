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
const home=await inspect("/");
assert.doesNotMatch(home.policy,/immutable/);
const path=home.bytes.toString().match(/src="(\/assets\/main-[\w-]+\.js)"/)?.[1];
assert.ok(path,"No versioned main script in home page");
const version=JSON.parse((await inspect("/version.json")).bytes.toString());
assert.ok(path.endsWith("-"+version.sourceHash.slice(0,10)+".js"));
const photo=images.covers.mobile[0].url;
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const js=await inspect(path);
const worker=await inspect("/reader-sw.js");
const cold=await inspect(photo);
const repeat=await inspect(photo);
assert.ok(worker.bytes.includes(path) && !worker.policy.includes("immutable") && worker.policy.includes("no-cache"));
assert.ok(js.policy.includes("immutable") && cold.policy.includes("immutable"));
assert.equal(hash(cold.bytes),version.sourceFiles["public"+photo]);
assert.equal(hash(cold.bytes),hash(repeat.bytes));
console.log("PASS: release",version.releaseId,"worker, public script and two identical mobile covers");
