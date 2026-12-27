import { test } from "node:test";
import assert from "node:assert/strict";
import {
  localMinute, minuteOfDay, windowBounds, formatMinute, selectWindow, approvedFragmentAsset,
  chooseDailyPaper, makeStaticFragmentReader, publicFragments
} from "./comment-fragment-logic.ts";
const date = "2026-03-21";
const row = (time: string, id: string, extras: Record<string, unknown> = {}) => ({
  date, time, id, author: "Synthetic author", text: "Synthetic text only",
  sourceLabel: "Synthetic source", tag: "neutral", approved: true, ...extras,
});
test("20:00 window includes 18:00 through 22:00 only, with inclusive boundaries", () => {
  const rows = [row("17:59","before"),row("18:00","start"),row("22:00","end"),row("22:01","after")];
  assert.deepEqual(selectWindow(publicFragments(rows,date),date,20*60).map(v=>v.id),["start","end"]);
});
test("uses device-local hour and minute (not UTC offset or geolocation)", () => {
  assert.equal(localMinute(new Date(2026,2,21,20,17)),1217);
});
test("clamps both midnight windows and never wraps into an adjacent date", () => {
  assert.deepEqual(windowBounds(30),[0,150]);
  assert.deepEqual(windowBounds(23*60+30),[1290,1439]);
  const rows=[row("00:00","this"),row("00:00","yesterday",{date:"2026-03-20"}),row("23:59","late")];
  assert.deepEqual(selectWindow(publicFragments(rows,date),date,30).map(v=>v.id),["this"]);
});
test("wrong date and rejected/draft/missing approval are excluded",()=>{
  const rows=[row("20:00","ok"),row("20:00","draft",{approved:false}),row("20:00","missing",{approved:undefined}),
  row("20:00","unsafe-alias",{approved:1}),row("20:00","other-day",{date:"2026-03-22"})];
  assert.deepEqual(publicFragments(rows,date).map(v=>v.id),["ok"]);
});
test("malformed time, impossible date and empty author do not become public",()=>{
  assert.equal(minuteOfDay("24:00"),undefined);assert.equal(minuteOfDay("7:00"),undefined);
  assert.equal(publicFragments([row("20:00","x",{date:"2026-02-30"})],"2026-02-30").length,0);
  assert.equal(publicFragments([row("20:00","x",{author:""})],date).length,0);
});
test("chronological order is stable for same minute; duplicates removed; weights do not reorder",()=>{
  const rows=[row("20:05","late",{tag:"scent"}),row("20:00","same1"),row("20:00","same2",{tag:"sound"}),row("20:00","same1")];
  assert.deepEqual(selectWindow(publicFragments(rows,date),date,1200).map(v=>v.id),["same1","same2","late"]);
});
test("strips unpublic fields, unknown tags and unsafe source schemes",()=>{
  const out=publicFragments([row("20:00","x",{tag:"not-a-tag",privateIdentity:"private",avatar:"private",sourceUrl:"javascript:alert(1)"})],date);
  assert.equal(out[0].tag,"neutral");assert.equal(out[0].sourceUrl,undefined);assert.equal(Object.hasOwn(out[0],"avatar"),false);
});
test("approved asset is versioned, same-origin and same-date; unpublished makes zero requests",()=>{
  const path="/comment-fragments/2026-03-21-0123456789ab.json";
  assert.equal(approvedFragmentAsset(date,{[date]:path}),path);
  for(const invalid of [undefined,"https://example.com/anything","/comment-fragments/2026-03-20-0123456789ab.json",path+"?x=1"])
    assert.equal(approvedFragmentAsset(date,{[date]:invalid}),undefined);
  assert.equal(formatMinute(0),"00:00");assert.equal(formatMinute(1439),"23:59");
});
test("single concurrent/static fetch per version; no fetch for empty manifest",async()=>{
  let calls=0;const read=makeStaticFragmentReader(async()=>{calls++;return [row("20:00","approved"),row("20:00","unapproved",{approved:false})];});
  const path="/comment-fragments/2026-03-21-0123456789ab.json";
  assert.deepEqual(await read(date,undefined),[]);assert.equal(calls,0);
  const [a,b]=await Promise.all([read(date,path),read(date,path)]);
  assert.deepEqual(a.map(x=>x.id),["approved"]);assert.equal(a,b);assert.equal(calls,1);
  await read(date,path);assert.equal(calls,1);
});
test("failure held without automatic retry",async()=>{
  let attempts=0;const read=makeStaticFragmentReader(async()=>{attempts++;throw new Error("offline");});
  const path="/comment-fragments/2026-03-21-0123456789ab.json";
  await assert.rejects(read(date,path));await assert.rejects(read(date,path));assert.equal(attempts,1);
});
test("daily paper draw limited to approved same-date local assets",()=>{
  const paper=(id:string,d:string,approved=true,href="/daily-paper/"+d+"-"+id+"-0123456789ab.html")=>({date:d,id,title:"Synthetic edition",href,approved});
  const papers=[paper("one",date),paper("two",date),paper("bad",date,false),paper("other","2026-03-22"),paper("unsafe",date,true,"https://example.com")];
  assert.equal(chooseDailyPaper(papers,date,0)?.id,"one");
  assert.equal(chooseDailyPaper(papers,date,0.999)?.id,"two");
  assert.equal(chooseDailyPaper([],date,0),undefined);
});
