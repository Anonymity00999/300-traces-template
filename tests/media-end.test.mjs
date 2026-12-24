import { test } from "node:test";
import assert from "node:assert/strict";
import { playbackFlag, playedThrough, coversRecording, audioFinished } from "../app/media-end.ts";
import { historyBackup, previewHistory } from "../app/history-import.ts";
import { personalExportFile } from "../app/participant-data.ts";
import { readHistoryText } from "../app/history-readable.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
const sample = PERIOD_AUDIO.find(x => x.status==="approved").id;
const audio = "audio-"+sample, film="film-main";
const blank={allTraces:[],relatedLinks:[],publicEventEntries:[],readIds:[],readingTime:{},periodImageReadIds:[],periodArticleReadIds:[]};
test("only complete player ranges, no seek gap or guessed end",()=>{
 for (let value of [null,[],[[8,10]],[[0,2],[4,10]],[[0,9.99]],[[0,Infinity]],[[0,"10"]],[[0,-3]],[[0,0]]]) assert.equal(coversRecording(value,10),false);
 for (let duration of [0,NaN,Infinity,undefined,"10"])assert.equal(coversRecording([[0,10]],duration),false);
 assert.equal(coversRecording([[0,4],[4,10]],10),true);
 const source={src:"a",currentSrc:"a",ended:true,seeking:false,error:null,duration:10,played:{length:1,start:()=>0,end:()=>10},hasAttribute:()=>true};
 assert.equal(audioFinished(source),true);
 for(let broken of [{ended:false},{error:{}},{currentSrc:"b"},{seeking:true},{duration:Infinity},{hasAttribute:()=>false}])assert.equal(audioFinished({...source,...broken}),false);
});
test("openings, imported flags and confirmed playback stay distinct",()=>{
 const ids=[audio,film,playbackFlag(film)];
 const preview=previewHistory(historyBackup({...blank,readIds:ids}),blank);
 assert.equal(preview.total,2);assert.equal(preview.added,2);
 assert.equal(playedThrough(new Set(preview.progress.ids),audio),false);
 assert.ok(playedThrough(new Set(preview.progress.ids),film));
 const next=previewHistory(historyBackup({...blank,readIds:ids}),{...blank,readIds:[film,audio]});
 assert.equal(next.added,0);assert.equal(next.updated,1);
 const no=previewHistory(historyBackup({...blank,readIds:[audio,playbackFlag(film),playbackFlag("film-film-one")]}),blank);
 assert.deepEqual(no.progress.ids,[audio]);assert.equal(no.skipped,2);
 assert.equal(playedThrough(new Set([playbackFlag(audio)]),audio),false);
});
for(const locale of ["zh","en"])for (let fmt of ["json","txt","csv","html","md"])test(locale+" "+fmt+" carries confirmed playback without counting it as another opening",()=>{
 const data={userCode:"fictional-pass-2026",browsingData:[{kind:"audio",id:sample,playedThrough:true},{kind:"film",id:"main"}],witnesses:[],readingTime:{}};
 const body=personalExportFile(fmt,data,locale,{total:2,images:0,articles:0},"").content;
 const raw=fmt==="json"?JSON.parse(body):readHistoryText(body,fmt);
 const p=previewHistory(raw,blank);
 assert.equal(p.added,2);assert.equal(p.total,2);
 assert.ok(playedThrough(new Set(p.progress.ids),audio));
 assert.equal(playedThrough(new Set(p.progress.ids),film),false);
});
