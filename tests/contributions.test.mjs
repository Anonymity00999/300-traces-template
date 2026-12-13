import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
// Node source tests use TS; production emits the existing project-standard .js imports.
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(error){if(error.code==='ERR_MODULE_NOT_FOUND'&&specifier.endsWith('.js')&&/contribution-/.test(specifier))return next(specifier.slice(0,-3)+'.ts',context);throw error}}});
const { createContributionService } = await import('../server/contribution-service.ts');
import { contributionInput, contributionName, contributionDateFromLocation, contributionSourceHost, contributionTitle } from '../app/contribution-logic.ts';

function memoryStore() {
  const data = new Map();let version = 0;
  return { data, failPublication: false, writes: 0,
    async read(path) { const entry=data.get(path);return entry ? structuredClone(entry) : null; },
    async create(path,value) { if(data.has(path))return false;this.writes++;data.set(path,{value:structuredClone(value),etag:String(++version)});return true; },
    async replace(path,value,etag) { if(this.failPublication&&path.endsWith('/public.json'))throw Error('storage_unavailable');if(data.get(path)?.etag!==etag)return false;this.writes++;data.set(path,{value:structuredClone(value),etag:String(++version)});return true; },
    async list(prefix) { return [...data.entries()].filter(([path])=>path.startsWith(prefix)).map(([,entry])=>structuredClone(entry.value)); },
  };
}
const id=n=>`11111111-1111-4111-8111-${String(n).padStart(12,'0')}`;
const input=(extra={})=>({date:'2026-03-21',url:'https://example.com/my-week',title:'这一周的事',excerpt:'当时看到的事情',name:'小河',participantKey:'personal-pass-123456',...extra});
const approve=(item,extra={})=>({id:item.id,expectedRevision:item.revision,actionId:id(100+item.revision),action:'approve',...extra});

test('link contribution requires only a public URL and a preselected valid day; text is optional and bounded',()=>{
  assert.equal(contributionInput({date:'2026-03-16',url:'https://example.com/'}).title,'');
  for(const url of ['file:///etc/passwd','javascript:alert(1)','http://localhost/a','http://127.0.0.1/a','http://10.0.0.1/a','http://[::1]/a','https://user:pass@example.com','http://example.local/a','http://example.com:8080/a'])assert.throws(()=>contributionInput(input({url})),/invalid_url/);
  assert.throws(()=>contributionInput(input({date:'2026-03-23'})),/invalid_date/);
  assert.throws(()=>contributionInput(input({name:'a'.repeat(51)})),/invalid_fields/);
  assert.equal(contributionInput(input({url:'https://example.com/story#fragment'})).url,'https://example.com/story#fragment');
});
test('a submission stays private until review and repeats are idempotent',async()=>{
  const store=memoryStore(),s=createContributionService(store);
  const receipt=await s.submit(id(1),input());assert.equal(receipt.accepted,true);
  assert.deepEqual((await s.publicList()).items,[]);
  assert.equal((await s.submit(id(1),input())).duplicate,true);
  await assert.rejects(()=>s.submit(id(1),input({participantKey:'another-pass-123456'})),/submission_conflict/);
  assert.equal((await s.reviewList()).length,1);
});
test('approve, edit, date change, withdraw and reapprove all match the actual public list',async()=>{
  const s=createContributionService(memoryStore());await s.submit(id(2),input());
  let item=(await s.reviewList())[0];let result=await s.review(approve(item));
  assert.equal(result.confirmed,true);assert.match(result.publicPath,/day=2026-03-21/);
  item=(await s.reviewList())[0];assert.equal(item.confirmed,true);
  await s.review(approve(item,{date:'2026-03-22',title:'修改后的标题',titleEn:'Revised title'}));
  assert.equal((await s.publicList()).items[0].date,'2026-03-22');assert.equal((await s.publicList()).items[0].titleEn,'Revised title');
  item=(await s.reviewList())[0];await s.review({...approve(item),action:'decline'});
  assert.equal((await s.publicList()).items.length,0);
  assert.equal((await s.reviewList())[0].status,'not-used');
  item=(await s.reviewList())[0];await s.review(approve(item));assert.equal((await s.publicList()).items.length,1);
});
test('a failed index write never returns a confirmed approval; canonical records remain repairable',async()=>{
  const store=memoryStore(),s=createContributionService(store);await s.submit(id(3),input());
  // Prime the index, then fail the actual publication write.
  await store.create('contributions/v1/public.json',{schema:1,entries:{}});store.failPublication=true;
  const payload=approve((await s.reviewList())[0]);await assert.rejects(()=>s.review(payload),/storage_unavailable/);
  assert.equal((await s.publicList()).items.length,0);assert.equal((await s.reviewList())[0].confirmed,false);
  assert.equal(store.data.size,2);store.failPublication=false;
  assert.equal((await s.review(payload)).confirmed,true);assert.equal((await s.publicList()).items.length,1);
});
test('concurrent approvals do not overwrite other people and stale review tabs cannot overwrite newer edits',async()=>{
  const s=createContributionService(memoryStore());await Promise.all(Array.from({length:6},(_,i)=>s.submit(id(i+10),input({url:`https://example.com/${i}`}))));
  const items=await s.reviewList();await Promise.all(items.map((item,i)=>s.review(approve(item,{actionId:id(1000+i)}))));
  assert.equal((await s.publicList()).items.length,6);
  await assert.rejects(()=>s.review(approve(items[0],{actionId:id(999)})),/review_conflict/);
});
test('publication retries and tombstone revisions cannot revive a withdrawn record',async()=>{
  const s=createContributionService(memoryStore());await s.submit(id(4),input());
  const payload=approve((await s.reviewList())[0]);await s.review(payload);await s.review(payload);
  const approved=(await s.reviewList())[0];await s.review({...approve(approved),action:'decline'});
  await assert.rejects(()=>s.review(payload),/review_conflict/);
  assert.equal((await s.publicList()).items.length,0);
});
test('public projection never includes reading passes, moderation actions, private status or metadata',async()=>{
  const s=createContributionService(memoryStore());await s.submit(id(5),input());await s.review(approve((await s.reviewList())[0]));
  const body=JSON.stringify(await s.publicList());for(const privateWord of ['personal-pass','participantKey','lastActionId','not-used','metadata'])assert.ok(!body.includes(privateWord));
  assert.equal((await s.ownRecords('personal-pass-123456')).length,1);assert.equal((await s.ownRecords('someone-else-123456')).length,0);
  assert.ok(!JSON.stringify(await s.reviewList()).includes('personal-pass'));
});
test('attribution and deep links are bilingual, explicit and keep the requested day',()=>{
  assert.equal(contributionSourceHost('https://'),'');assert.equal(contributionTitle({title:'',url:''},'en'),'External link');
  assert.equal(contributionName('小河','zh'),'村民 小河 投稿');assert.equal(contributionName('村民小河','zh'),'村民小河 投稿');
  assert.equal(contributionName('River','en'),'Contributed by River');assert.equal(contributionName('','en'),'Contributed by a villager');
  assert.equal(contributionDateFromLocation('?day=2026-03-22'),'2026-03-22');assert.equal(contributionDateFromLocation('?day=2026-10-23'),null);
});
test('new moderation is a separate noindex entry and reuses retired functions without adding upload channels',async()=>{
  const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  assert.ok(config.rewrites.some(x=>x.source==='/api/contributions'&&x.destination.includes('contributions=1')));
  assert.ok(config.rewrites.some(x=>x.source==='/api/review'));
  const form=await readFile(new URL('../app/contributions.tsx',import.meta.url),'utf8');assert.doesNotMatch(form,/type="file"|fetchReferenceMetadata|dangerouslySetInnerHTML/);
  assert.match(await readFile(new URL('../review/index.html',import.meta.url),'utf8'),/noindex,nofollow,noarchive/);
  assert.match(await readFile(new URL('../api/participant-export.ts',import.meta.url),'utf8'),/ownContributionRecords\(key as string\)/);
});
test('server runtime imports follow emitted JS paths, not development-only TS paths',async()=>{
  for(const file of ['api/references.ts','api/admin.ts','api/participant-export.ts','server/contribution-service.ts','server/contribution-blob.ts','server/contribution-handlers.ts']) {
    const code=await readFile(new URL('../'+file,import.meta.url),'utf8');assert.doesNotMatch(code,/^import.*from ["'][^"']+\.ts["']/m,file);
  }
});
