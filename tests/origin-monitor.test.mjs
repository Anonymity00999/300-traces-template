import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspect, transition, webCheck, dnsCheck, localCheck } from "../scripts/check-origin.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
const paths = ["/", "/reader-sw.js", "/version.json", "/assets/main.js"];
const base = {
  host: "example.org", release: "global-test", deployment: "dpl_test",
  ns: ["ns1.example.org", "ns2.example.org"], ipv4: ["192.0.2.1", "192.0.2.2"], ipv6: [],
  files: Object.fromEntries(paths.map(path => [path, digest(path)])),
  settings: digest('{"relatedLinks":[]}'),
};
const good = {
  status: 200,
  expiry: Date.now() + 60 * 86400000,
  headers: { "content-type": "text/html", "strict-transport-security": "max-age=63072000" },
  bytes: Buffer.from("/"), size: 1,
};
const dns = (type, values) => ({
  Status: 0, Question: [{ name: base.host, type }],
  Answer: values.map(data => ({ name: base.host + ".", type, data })),
});

test("tolerate DNS rotation, flag a new nameserver, address, alias or HTTPS service binding", () => {
  assert.equal(dnsCheck(base,"A",dns(1,[...base.ipv4].reverse()),"dns"), undefined);
  assert.equal(dnsCheck(base,"NS",dns(2,base.ns.map(v => v.toUpperCase()+".")),"dns"), undefined);
  for (const [type, num, value] of [["NS",2,"other.example."],["A",1,"192.0.2.3"],["AAAA",28,"2001:db8::1"],["HTTPS",65,"1 example."]])
    assert.equal(dnsCheck(base,type,dns(num,[value]),"dns").level, "alert");
  const alias = dns(1,base.ipv4);
  alias.Answer.push({ name: base.host, type: 5, data: "changed.example." });
  assert.equal(dnsCheck(base,"A",alias,"dns").reason, "new-alias");
  assert.equal(dnsCheck(base,"A",{Status:2},"dns").level,"incomplete");
  assert.equal(dnsCheck(base,"A",{Status:3},"dns").level,"alert");
  assert.equal(localCheck(base,["192.0.2.8"]).level,"alert");
});

test("reject changed destinations, HTTP downgrades and unexpected refresh headers", () => {
  const upgrade = {status:308,headers:{location:"https://example.org/"}};
  assert.equal(webCheck(base,"http",upgrade), undefined);
  for (const location of ["http://example.org/", "https://example.org.other.example/", "https://example.org/other"])
    assert.equal(webCheck(base,"http",{...upgrade,headers:{location}}).level,"alert");
  assert.equal(webCheck(base,"/",upgrade).level,"alert");
  assert.equal(webCheck(base,"/",{...good,headers:{refresh:"1"}}).level,"alert");
});

test("certificate renewal, expiry, unavailable certificate and weakened HSTS are distinct", () => {
  assert.equal(webCheck(base,"/",good), undefined);
  assert.equal(webCheck(base,"/",{...good,expiry:0}).level,"alert");
  assert.equal(webCheck(base,"/",{...good,expiry:NaN}).level,"incomplete");
  assert.equal(webCheck(base,"/",{...good,expiry:Date.now()+86400000}).level,"warning");
  assert.equal(webCheck(base,"/",{...good,headers:{"content-type":"text/html"}}).reason,"hsts-weakened");
});

test("tampered page, version, script, service worker and settings fail against independent hashes", () => {
  for (const path of paths) assert.equal(webCheck(base,path,{...good,bytes:Buffer.from("different")}).reason,"content-changed");
  assert.equal(webCheck(base,"/api/site-settings",{...good,bytes:Buffer.from("{}")}).reason,"settings-changed");
  assert.equal(webCheck(base,"/api/site-settings",{...good,bytes:Buffer.from("invalid")}).reason,"settings-invalid");
  assert.equal(webCheck(base,"/",{...good,status:503}).level,"incomplete");
});

test("an injected redirect stays unvisited and TLS failure triggers an alert with no payload leak", async () => {
  const seen = [];
  const get = async input => {
    const u = new URL(input);
    seen.push(u.host);
    if (u.host !== base.host) {
      const type = u.searchParams.get("type");
      const [num, values] = { A:[1,base.ipv4], NS:[2,base.ns], AAAA:[28,[]], HTTPS:[65,[]] }[type];
      return {...good,bytes:Buffer.from(JSON.stringify(dns(num,values)))};
    }
    if (u.protocol === "http:") return {...good,status:308,headers:{location:"https://example.org/"}};
    if (u.pathname === "/") return {...good,status:302,headers:{location:"https://elsewhere.example/private-value"}};
    if (u.pathname === "/version.json") throw Object.assign(new Error("private-value"),{code:"ERR_TLS_CERT_ALTNAME_INVALID"});
    return {...good,bytes:Buffer.from(u.pathname === "/api/site-settings" ? '{"relatedLinks":[]}' : u.pathname)};
  };
  const result = await inspect(base,{get,addresses:async()=>base.ipv4});
  assert.equal(result.status,"alert");
  assert.deepEqual(result.issues.map(i=>i.reason).sort(),["tls-verification-failed","unexpected-redirect"]);
  assert.equal(seen.includes("elsewhere.example"),false);
  assert.ok(!JSON.stringify(result).includes("private-value"));
  await assert.rejects(inspect({...base,files:{...base.files,"//other.example":digest("")}},{get}));
});

test("report a new failure and recovery, keep a gap distinct, bound history", () => {
  const run = status => ({status,issues:[],at:"2026-01-01",checks:5});
  const a = transition({},run("alert"));
  assert.equal(a.event,"new");
  assert.equal(transition(a,run("alert")).event,"ongoing");
  const gap = transition(a,run("incomplete"));
  assert.ok(gap.unresolved);
  assert.equal(transition(gap,run("ok")).event,"recovered");
  let state = {};
  for (let i = 0; i < 350; i++) state = transition(state,run("ok"));
  assert.equal(state.history.length,336);
  assert.equal(state.event,"quiet");
});
