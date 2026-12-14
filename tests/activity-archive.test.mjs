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
  const core=personalExport(pass,[{kind:"trace",id:"a",titleZh:"记录"}],{},[{id:"post",title:"投稿",status:"pending"}]);
  const data={...core,activities:mine.map(item=>({...item,action:item.kind})),source:PROJECT_SOURCE};
  for(const locale of ["zh","en"]) for(const format of exportFormats){
    const {content}=personalExportFile(format,data,locale,{total:1,images:0,articles:0},"");
    assert.doesNotMatch(content,/hidden|secret|unknown-input/);
    assert.ok(content.includes("ABCD1234") && content.includes("clock-open"));
    assert.ok(content.lastIndexOf(PROJECT_SOURCE.email)>content.lastIndexOf(PROJECT_SOURCE.zhihu));
    const read=format==="json"?JSON.parse(content):readHistoryText(content,format);
    assert.equal(read.browsingData.length,1);
    assert.equal(read.browsingData[0].id,"a");
  }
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
