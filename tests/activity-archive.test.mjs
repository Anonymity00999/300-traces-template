import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { personalExport, personalExportFile, exportFormats } from "../app/participant-data.ts";
import { PROJECT_SOURCE } from "../app/project-contact.ts";
import { readHistoryText } from "../app/history-readable.ts";
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("./") && !name.endsWith(".ts") && context.parentURL?.endsWith(".ts"))
      return next(name + ".ts", context);
    return next(name, context);
  },
});
const {recordActivity,ownActivities,setActivityPass} = await import("../app/reader-activity.ts");
const pass = "first-reader-12345678", other = "other-reader-87654321";
test("scope events by pass, retain counts not raw inputs and never send them through history import", () => {
  const map = new Map();
  globalThis.window = {localStorage:{getItem:key=>map.get(key),setItem:(k,v)=>map.set(k,v)}};
  setActivityPass(pass);
  map.set("trace-archive-passport-v1",other);
  for (const at of ["2026-03-16T01:20:00.000Z","2026-03-16T01:20:07.000Z"])
    recordActivity({kind:"clock-open",at});
  recordActivity({kind:"feedback",receipt:"ABCD1234",rating:5,message:"hidden body",receiptKey:"hidden key",contact:"hidden email"});
  recordActivity({kind:"room-message",detail:"hidden chat",title:"hidden title"});
  recordActivity({kind:"instruction-step",id:"secret",status:"added"},other);
  recordActivity({kind:"invalid", id:"unknown"});
  const mine=ownActivities(pass);
  assert.equal(mine.length,3);
  assert.equal(mine[0].count,2);
  assert.equal(mine[0].firstAt,"2026-03-16T01:20:00.000Z");
  assert.equal(mine[0].at,"2026-03-16T01:20:07.000Z");
  assert.equal(ownActivities(other).length,1);
  assert.equal(ownActivities("").length,0);
  assert.doesNotMatch(JSON.stringify([...map.values()]),/hidden/);
  const core=personalExport(pass,[{kind:"trace",id:"a",titleZh:"记录"}],{},[{id:"internal-post",title:"投稿",status:"pending"}]);
  const actions = [
    ...mine,
    {kind:"contribution-status",id:"internal-post",receipt:"DEAD1234",status:"approved"},
    {kind:"instruction-step",id:"internal-instruction",status:"started"},
    {kind:"instruction",id:"internal-instruction",title:"一起看电影",status:"done"},
    {kind:"date",id:"2026-03-17"},
  ];
  const data={...core,activities:actions.map(item=>({...item,action:item.kind})),source:PROJECT_SOURCE};
  for(const locale of ["zh","en"]) for(const format of exportFormats){
    const {content}=personalExportFile(format,data,locale,{total:1,images:0,articles:0},"");
    assert.doesNotMatch(content,/hidden|secret|unknown-input|ABCD1234|DEAD1234|internal-post|internal-instruction|回执号|"receipt"/);
    assert.equal(content.split(pass).length, 2, "Only the shared receipt code appears");
    for (const value of ["clock-open", "feedback", "投稿", "一起看电影", "2026-03-17"]) {
      assert.ok(content.includes(value), format + " missing " + value);
    }
    assert.ok(content.includes(format === "json" ? '"rating": 5' : "5/5"));
    assert.ok(content.lastIndexOf(PROJECT_SOURCE.email)>content.lastIndexOf(PROJECT_SOURCE.zhihu));
    const read=format==="json"?JSON.parse(content):readHistoryText(content,format);
    if (format === "json") {
      assert.equal(read.activities.find(a=>a.kind==="instruction-step").title, "一起看电影");
      assert.equal(read.activities.find(a=>a.kind==="contribution-status").title, "投稿");
    }
    assert.equal(read.browsingData.length,1);
    assert.equal(read.browsingData[0].id,"a");
  }
  assert.equal(data.witnesses[0].id, "internal-post");
  assert.equal(data.activities.find(a=>a.kind==="feedback").receipt, "ABCD1234");
  const storage=window.localStorage;
  const first=JSON.parse(storage.getItem("300-traces-actions-v1"))[0];
  storage.setItem("300-traces-actions-v1",JSON.stringify(Array.from({length:768},(_,i)=>({...first,event:{...first.event,id:String(i)}}))));
  recordActivity({kind:"date",id:"2026-03-16"});
  assert.ok(ownActivities(pass).length <= 768);
  assert.ok(storage.getItem("300-traces-actions-v1").length <= 245760);
  window.localStorage.setItem=()=>{throw Error("full")};
  assert.doesNotThrow(()=>recordActivity({kind:"clock-pause"}));
  delete globalThis.window;
});
