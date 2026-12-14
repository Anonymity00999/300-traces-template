import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fakeBlob } from "./feedback-fixture.mjs";
const { default: handler } = await import("../api/participant-export.ts");
const { contributionStore } = await import("../server/contribution-blob.ts");
const { createContributionService } = await import("../server/contribution-service.ts");
const service = createContributionService(contributionStore);

async function pull(key, includeEarlier = false) {
  const response = {
    status(code) { this.code = code; return this; },
    setHeader(name, v) { this[name.toLowerCase()] = v; return this; },
    send(value) { this.data = JSON.parse(value); },
  };
  await handler({ method:"POST", headers:{"x-forwarded-for": "192.0.2.9"}, body:{key,includeEarlier} }, response);
  assert.match(response["cache-control"],/no-store/);
  return response;
}

test("all indexed submissions export without a list or write, with a five-item progress window", async () => {
  const user = randomUUID(), stranger = randomUUID();
  for (let i = 0; i < 8; i++) {
    const owner = i === 0 ? stranger : user;
    const id = randomUUID();
    const result = await service.submit(id, {
      date:"2026-03-17", url:"https://example.org/march", name:"Author",
      title:i === 0 ? "Other reader" : "Title " + i, excerpt:"My text", participantKey:owner,
    });
    await service.rememberReceipt(owner, result);
  }
  assert.equal((await service.receipts(user)).length, 5);
  const before = fakeBlob.version, lists = fakeBlob.lists;
  const res = await pull(user);
  assert.equal(res.code, 200);
  assert.equal(res.data.records.length, 7);
  assert.ok(res.data.records.every(row => row.status === "pending" && row.excerpt === "My text"));
  assert.doesNotMatch(JSON.stringify(res.data), /Other reader|participantKey|revision|reviewer|receiptKey/);
  assert.equal(fakeBlob.lists, lists);
  assert.equal(fakeBlob.version, before);
  assert.deepEqual((await pull(randomUUID())).data.records, []);
});

test("the optional legacy lookup excludes private feedback and other passes",async () => {
  const user = randomUUID(), other = randomUUID();
  for (const [key,kind,title] of [[user,"event","My old post"],[user,"feedback","Hidden mail"],[other,"media","Other caption"]]) {
    const id = randomUUID();
    await contributionStore.create("submissions/approved/" + id + ".json",{
      id, participantKey:key, recordKind:kind, title, status:"approved",createdAt:"2026-01-01T01:00:00Z",
      contact:"hidden@example.invalid", reviewer:"never shared",
    });
  }
  const before = fakeBlob.lists;
  assert.deepEqual((await pull(user)).data.records, []);
  const res = await pull(user,true);
  assert.equal(fakeBlob.lists - before,4);
  assert.equal(res.data.records.length,1);
  assert.equal(res.data.records[0].title,"My old post");
  assert.doesNotMatch(JSON.stringify(res.data),/Hidden mail|Other caption|example.invalid|never shared/);
});

test("a short reference alone cannot authorise a download",async()=>{
  assert.equal((await pull("12345678")).code,400);
});
