import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { traceId,traceIsRead,traceCandidates,nextDistinctId,nextTraceId,ensurePeriodImage,periodImageSelection,periodSelection,hasTraceExcerpt,translationFor,needsProgressSave } from "../app/reading-logic.ts";
import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import { bilibiliEmbedUrl } from "../app/media.ts";
import { createHash } from "node:crypto";

const traces=Array.from({length:8},(_,i)=>({id:i+1,sourceId:`source-${i+1}`,type:i===7?"idea":"article",title:`Article ${i+1}`,excerpt:"A real excerpt",sourceUrl:`https://example.com/${i+1}`}));
test("only new openings and changed times require a save, not passive draws or reordered IDs", () => {
  const empty = { ids: [], readingTime: {}, periodImageIds: ["photo"], periodArticleIds: ["preview"] };
  assert.equal(needsProgressSave(empty), false);
  const first = "2026-03-16T09:00:00.000Z";
  const last = "2026-03-17T09:00:00.000Z";
  const remote = { ids: ["a","b"], readingTime: { a: { firstOpenedAt: first, lastOpenedAt: last } } };
  assert.equal(needsProgressSave({ ...remote, scratchResetAt: last }, remote), true);
  assert.equal(needsProgressSave({ ...remote, scratchResetAt: first }, { ...remote, scratchResetAt: last }), false);
  assert.equal(needsProgressSave({ ...remote, ids: ["b","a"] }, remote), false);
  assert.equal(needsProgressSave({ ...empty, ids: ["a"] }, remote), false);
  assert.equal(needsProgressSave({ ...empty, ids: ["c"] }, remote), true);
  const earlier = { ...remote, readingTime: { a: { firstOpenedAt: first, lastOpenedAt: first } } };
  assert.equal(needsProgressSave(earlier, remote), false);
  assert.equal(needsProgressSave(remote, earlier), true);
});
test("storage hydration cannot consume two initial images before either is rendered",()=>{
  const pool=[{id:"a"},{id:"b"},{id:"c"}];
  const first=ensurePeriodImage(pool,new Set(),{currentId:null,cycleIds:[]});
  assert.equal(first.cycleIds.length,1);
  assert.equal(ensurePeriodImage(pool,new Set([first.currentId]),first),first);
  assert.deepEqual(ensurePeriodImage([],new Set(),first),{currentId:null,cycleIds:[]});
});
test("each of the seven days has at least seven distinct bilingual images with local assets and exact source dates",async()=>{
  const images=PERIOD_IMAGES.filter(image=>image.status==="approved");
  assert.equal(new Set(images.map(image=>image.id)).size,images.length);
  const hashes=new Set();
  for(const image of images){
    assert.equal(image.date,image.sourceDate);
    assert.match(image.sourceUrl,/^https:\/\//);
    assert.ok(image.caption && image.captionEn && image.alt && image.altEn);
    assert.match(image.imageUrl,/^\/period-images\//);
    const bytes=await readFile(new URL(`../public${image.imageUrl}`,import.meta.url));
    const isPNG=bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a";
    const isJPEG=bytes.subarray(0,3).toString("hex")==="ffd8ff";
    const isWebP=bytes.toString("ascii",0,4)==="RIFF" && bytes.toString("ascii",8,12)==="WEBP";
    assert.ok((isPNG && image.imageUrl.endsWith(".png")) || (isJPEG && /\.jpe?g$/.test(image.imageUrl))
      || (isWebP && image.imageUrl.endsWith(".webp")), `image file type must match URL: ${image.id}`);
    const hash=createHash("sha256").update(bytes).digest("hex");
    assert.ok(!hashes.has(hash),`duplicate image bytes: ${image.id}`);hashes.add(hash);
  }
  for(let day=16;day<=22;day++)assert.ok(images.filter(image=>image.date===`2026-03-${day}`).length>=7);
  assert.equal(images.some(image=>image.id==="tehran-nowruz-flowers-2026-03-19"),false);
});
test("the Jurong dragon dance retains the exact credited photograph in one correctly named PNG",async()=>{
  const directory=new URL("../public/period-images/",import.meta.url);
  const names=(await readdir(directory)).filter(name=>name.startsWith("dragon-dance-2026-03-20"));
  assert.deepEqual(names,["dragon-dance-2026-03-20.png"]);
  const photo=PERIOD_IMAGES.find(i=>i.id==="dragon-dance-2026-03-20");
  assert.equal(photo.imageUrl,"/period-images/"+names[0]);
  const bytes=await readFile(new URL(names[0],directory));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),
    "5024d28b74e0a3818e5f72deedbaf6bf5025defa4a754fab14623de3fbb5d51e");
});
test("image refresh leaves the last unread card even before its seen effect commits",()=>{
  const pool=[{id:"a"},{id:"b"},{id:"c"}];
  const next=periodImageSelection(pool,new Set(["a","b"]),{currentId:"c",cycleIds:["c"]},()=>0);
  assert.notEqual(next.currentId,"c");
});
test("image draws finish every daily cycle without early repeats, including batched clicks and returning visitors",()=>{
  const pool=Array.from({length:8},(_,i)=>({id:`image-${i}`}));
  for(const seen of [new Set(),new Set(pool.map(x=>x.id))]) {
    let state={currentId:null,cycleIds:[]};
    for(let cycle=0;cycle<5;cycle++) {
      const ids=[];
      for(let i=0;i<pool.length;i++){const last=state.currentId;state=periodImageSelection(pool,seen,state,()=>0);assert.notEqual(state.currentId,last);ids.push(state.currentId);}
      assert.equal(new Set(ids).size,pool.length);
    }
  }
});
test("image draws prioritise not-yet-encountered images and handle empty, single and switched-day pools",()=>{
  const pool=[{id:"a"},{id:"b"},{id:"c"}];
  assert.equal(periodImageSelection(pool,new Set(["a","b"]),{currentId:"a",cycleIds:["a"]},()=>0).currentId,"c");
  assert.deepEqual(periodImageSelection([],new Set(),{currentId:"a",cycleIds:["a"]}),{currentId:null,cycleIds:[]});
  assert.equal(periodImageSelection([{id:"a"}],new Set(),{currentId:"a",cycleIds:["a"]}).currentId,"a");
  assert.equal(periodImageSelection([{id:"other-day"}],new Set(),{currentId:"a",cycleIds:["a"]}).currentId,"other-day");
});
test("the seven article entries can be encountered without an early repeat",()=>{
  const seen=new Set(),read=new Set();let current="";
  for(let i=0;i<7;i++) {
    const pool=traceCandidates(traces,"article",read,current,seen);
    assert.ok(pool.length);const next=pool[0];
    assert.equal(next.type,"article");assert.ok(!seen.has(traceId(next)));
    current=traceId(next);seen.add(current);
  }
  assert.equal(read.size,0,"drawing never marks content read");
  assert.ok(traceCandidates(traces,"article",read,current,seen).every(t=>traceId(t)!==current));
});
test("unread priority, single-entry filters and an empty collection are safe",()=>{
  const read=new Set(["trace-source-1","2","trace-3"]);
  assert.ok(traceCandidates(traces,"article",read,"source-4",new Set()).every(t=>!traceIsRead(read,t)));
  assert.equal(traceCandidates(traces,"idea",read,"source-8",new Set()).length,1);
  assert.deepEqual(traceCandidates([],"article",read,"",new Set()),[]);
  const almostRead=new Set(traces.slice(1).map(t=>`trace-${traceId(t)}`));
  assert.ok(traceCandidates(traces,"all",almostRead,"source-1",new Set()).every(t=>traceId(t)!=="source-1"));
});
test("a rapid second draw cannot leave the already-visible trace on screen",()=>{
  const candidates=[traces[1],traces[2],traces[3]];
  assert.equal(nextTraceId(candidates,"source-2",()=>0),"source-3");
  assert.equal(nextTraceId([traces[1]],"source-2",()=>0),"source-2");
  assert.equal(nextTraceId([],"source-2",()=>0),"source-2");
});
test("a rapid second image draw cannot keep the image already on screen",()=>{
  const images=[{id:"image-1"},{id:"image-2"},{id:"image-3"}];
  assert.equal(nextDistinctId(images,"image-1",(image)=>image.id,()=>0),"image-2");
  assert.equal(nextDistinctId(images,"image-3",(image)=>image.id,()=>.99),"image-1");
  assert.equal(nextDistinctId([],"image-1",(image)=>image.id,()=>0),null);
});
test("legacy reading keys are recognised without counting unrelated kinds",()=>{
  for(const key of ["source-1","1","trace-source-1","trace-1"]) assert.ok(traceIsRead(new Set([key]),traces[0]));
  assert.equal(traceIsRead(new Set(["image-source-1","audio-1"]),traces[0]),false);
});
test("dated refresh fills with unseen entries then non-current cards without duplicates",()=>{
  const current=["source-1","source-2","source-3"],seen=new Set(traces.slice(0,6).map(traceId));
  const result=periodSelection(traces,seen,current,()=>.2);
  assert.equal(result.length,3);assert.equal(new Set(result.map(traceId)).size,3);
  assert.ok(result.slice(0,2).every(t=>!seen.has(traceId(t))));
  assert.ok(result.every(t=>!current.includes(traceId(t))));
  assert.equal(periodSelection(traces.slice(0,2),new Set(),[],()=>.5).length,2);
  assert.deepEqual(periodSelection([],seen,current),[]);
});
test("placeholder excerpts are not presented or translated as content",()=>{
  for(const s of ["想法","  想法 ","文章","回答","Idea",undefined,""]) assert.equal(hasTraceExcerpt(s),false);
  assert.equal(hasTraceExcerpt("这是一个关于海的想法。"),true);
});
test("a translation is only displayed with its own source article",()=>{
  const translation={traceId:"source-1",title:"One",excerpt:"Only article one"};
  assert.equal(translationFor(traces[0],translation),translation);
  assert.equal(translationFor(traces[1],translation),null);
});
test("the complete archive retains unique HTTPS source links and all three types",async()=>{
  const data=(await Promise.all([0,1,2].map(async i=>JSON.parse(await readFile(new URL(`../app/data/trace-data-${i}.json`,import.meta.url),"utf8"))))).flat();
  assert.equal(data.length,294);
  assert.equal(new Set(data.map(t=>t.sourceUrl)).size,294);
  assert.equal(new Set(data.map(t=>t.sourceId)).size,294);
  for(const t of data) { assert.equal(new URL(t.sourceUrl).protocol,"https:");assert.ok(t.title && t.author); }
  for(const type of ["idea","article","answer"]) assert.ok(data.some(t=>t.type===type));
});
test("prepared data preserves supplied English titles and brightness does not erase the surface",async()=>{
  const data=await readFile(new URL("../app/data/trace-types.ts",import.meta.url),"utf8");
  const shader=await readFile(new URL("../app/held-water.tsx",import.meta.url),"utf8");
  assert.match(data,/trace\.titleEn\?\.trim\(\) \|\| TITLE_TRANSLATIONS/);
  assert.match(shader,/float texture = current\*\.018\+striation\*\.009\+grain\*\.008/);
  assert.match(shader,/gl_FragColor = vec4\(color,alpha\)/);
  assert.doesNotMatch(shader,/vec3\(1\.,\.974,\.903\)/);
});
test("Bilibili embeds use the configured part and no other source parameters", () => {
  const id = "BV1xx411c7mD";
  const video = "https://www.bilibili.com/video/" + id;
  const player = "https://player.bilibili.com/player.html?bvid=" + id;
  assert.equal(bilibiliEmbedUrl(video), player + "&p=1&autoplay=1&danmaku=0");
  assert.equal(bilibiliEmbedUrl(video + "/?p=3"), player + "&p=3&autoplay=1&danmaku=0");
  const verified = { bvid: id, part: 1, cid: "123456" };
  assert.equal(bilibiliEmbedUrl(video, verified), player + "&cid=123456&autoplay=1&danmaku=0");
  assert.equal(bilibiliEmbedUrl(video + "/?p=2", verified), bilibiliEmbedUrl(video + "/?p=2"));
  assert.equal(bilibiliEmbedUrl(video, { ...verified, bvid: "BV1YY411c7mD" }), bilibiliEmbedUrl(video));
  assert.equal(bilibiliEmbedUrl(video, { ...verified, cid: "1&x=2" }), bilibiliEmbedUrl(video));
  assert.equal(bilibiliEmbedUrl(video.replace("www.", "") + "?p=12"), player + "&p=12&autoplay=1&danmaku=0");
  for (const invalid of [
    "", "https://b23.tv/abc", video.replace("https:", "http:"), video.replace("www.", "user@www."),
    video.replace(".com/", ".com.example.org/"), video.slice(0, -1), video + "x", video + "/more",
    video + "?p=0", video + "?p=100000", video + "?p=1&p=2", video + "?p=1&cid=234",
    video + "?share_source=copy_web", video + "#extra",
  ]) assert.equal(bilibiliEmbedUrl(invalid), "", invalid);
});
test("the main film follows the interface language and separates playback from the source link",async()=>{
  const entrance=await readFile(new URL("../app/film-player.tsx",import.meta.url),"utf8");
  assert.match(entrance,/className="media-status".*text\.mediaUnavailable/);
  assert.doesNotMatch(entrance,/影像即将抵达|coming to Bilibili/);
  assert.match(entrance,/bilibiliEmbedUrl\(sourceUrl, VERIFIED_BILIBILI_PART\)/);
  assert.match(entrance,/<button\s[^>]*className="film-play-poster"/);
  assert.doesNotMatch(entrance,/<a\s[^>]*className="film-play-poster"/);
  assert.match(entrance,/<a\s[^>]*className="film-source-link"[^>]*href=\{sourceUrl\}/);
  assert.match(entrance,/<button[^>]+className="film-switch"[^>]*onClick=\{switchPlatform\}/);
  assert.doesNotMatch(entrance,/film-route-options|selectRoute|setRoute/);
  assert.match(entrance,/route === "vimeo" && embed/);
  assert.match(entrance,/event.source !== iframe.current\?\.contentWindow/);
  assert.doesNotMatch(entrance,/<video|zhihuVideoUrl/);
});
test("desktop depth and dated reading layout do not override the mobile surface",async()=>{
  const css=await readFile(new URL("../app/held-water.css",import.meta.url),"utf8");
  assert.doesNotMatch(css,/\.spatial-(?:canvas|fallback)[^{]*\{[^}]*filter\s*:/);
  assert.match(css,/period-fragment-main \{ display:grid;[^}]*grid-template-columns:minmax\(150px,19%\) minmax\(0,1fr\)/);
  assert.match(css,/\.period-fragments \{ grid-template-columns:1fr;[^}]*background:transparent; \}/);
  assert.match(css,/\.period-memory::before/);
  assert.match(css,/\.period-sound-layer::after/);
  assert.match(css,/repeating-linear-gradient\(180deg,#39746b0d/);
  assert.match(css,/\.trace-card h3 \{ max-width:720px; font-size:clamp\(24px,2\.15vw,31px\)/);
  assert.doesNotMatch(css,/held-arrival/);
});
test("dated images keep their ratio while articles can grow without clipping titles or actions",async()=>{
  const css=await readFile(new URL("../app/held-water.css",import.meta.url),"utf8");
  assert.match(css,/period-image-stack \{ position:relative; align-self:start; width:100%; min-height:0; aspect-ratio:4 \/ 3/);
  assert.match(css,/period-image-stack > \.period-image-primary \{ position:absolute; inset:0;[^}]*aspect-ratio:auto/);
  assert.match(css,/@media \(min-width:761px\)[\s\S]*period-fragments \{[^}]*grid-auto-rows:minmax\(150px,auto\)[^}]*min-height:450px/);
  assert.match(css,/period-fragment-main strong \{[^}]*display:block;[^}]*overflow-wrap:anywhere/);
  assert.doesNotMatch(css,/period-fragments \{[^}]*overflow:hidden/);
  assert.match(css,/period-fragment-main \.period-fragment-excerpt \{[^}]*-webkit-line-clamp:1/);
  assert.match(css,/period-timeline-date \{[^}]*white-space:nowrap;[^}]*word-break:keep-all/);
  assert.match(css,/@media \(max-width:760px\)[\s\S]*period-fragments \{[^}]*grid-auto-rows:minmax\(180px,auto\)[^}]*min-height:540px/);
});

test("reviewed excerpts follow their original source even when the archive is reordered", async () => {
  const { prepareTraceData } = await import("../app/data/trace-types.ts");
  const { EXCERPT_TRANSLATIONS } = await import("../app/data/excerpt-translations.ts");
  const sources = (await Promise.all([0, 1, 2].map(async i =>
    JSON.parse(await readFile(new URL(`../app/data/trace-data-${i}.json`, import.meta.url), "utf8"))
  ))).flat().reverse();
  const records = prepareTraceData(sources);
  const excerpts = records.filter(t => hasTraceExcerpt(t.excerpt));
  assert.deepEqual(new Set(Object.keys(EXCERPT_TRANSLATIONS)), new Set(excerpts.map(t => t.sourceId)));
  for (const trace of records) {
    assert.ok(trace.titleEn?.trim(), trace.id);
    if (!hasTraceExcerpt(trace.excerpt) || EXCERPT_TRANSLATIONS[trace.sourceId] === null) {
      assert.equal(trace.excerptEn, undefined);
      continue;
    }
    assert.ok(trace.excerptEn?.trim(), trace.id);
    assert.equal(trace.excerptEn, EXCERPT_TRANSLATIONS[trace.sourceId]);
    assert.equal(trace.excerptEn.endsWith("…"), trace.excerpt.endsWith("…"));
  }
  assert.equal(prepareTraceData([{ ...excerpts[0], excerptEn: " Editor’s copy " }])[0].excerptEn, "Editor’s copy");
});
