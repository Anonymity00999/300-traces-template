import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanIds, cleanOpeningTimes, mergeOpeningTimes, recordOpening, ownLocalWitnesses, personalExport, personalExportMarkdown } from '../app/participant-data.ts';
import { revealedScratchFilm } from '../app/data/scratch-films.ts';
test('scratch choice is restored from this pass and cannot show the other revealed film', () => {
  assert.equal(revealedScratchFilm(new Set()), undefined);
  assert.equal(revealedScratchFilm(new Set(['film-film-two']))?.id, 'film-two');
  assert.equal(revealedScratchFilm(new Set(['film-film-two','film-film-one']))?.id, 'film-two');
  assert.equal(revealedScratchFilm(new Set(['film-main'])), undefined);
});
test('personal archive has exactly four categories and strips operational/private fields', () => {
  const data = personalExport('test-code', [{ id:'a', kind:'trace', sourceUrl:'https://example.org/a', excerptZh:'not needed', metadata:'secret' }], {}, [{ id:'w', url:'https://example.org', contact:'private', participantKey:'secret', status:'pending', metadata:{} }]);
  assert.deepEqual(Object.keys(data), ['userCode','browsingData','readingTime','witnesses']);
  assert.deepEqual(data.witnesses, [{id:'w',url:'https://example.org'}]);
  assert.equal(data.browsingData[0].excerptZh, undefined);
});
test('local witnesses exclude other passes, legacy unassigned records and feedback', () => {
  const base={id:'w',createdAt:'2026-03-16',recordKind:'witness',record:{title:'mine'}};
  assert.deepEqual(ownLocalWitnesses([{...base,userCode:'a'}, {...base,userCode:'b'}, base, {...base,userCode:'a',recordKind:'feedback'}], 'a'), [{id:'w',createdAt:'2026-03-16',title:'mine'}]);
});
test('opening dates preserve first and latest dates without inventing duration', () => {
  const first=recordOpening({},'trace-a','2026-03-16T00:00:00Z');
  const next=recordOpening(first,'trace-a','2026-03-17T00:00:00Z');
  assert.deepEqual(next['trace-a'], {firstOpenedAt:'2026-03-16T00:00:00.000Z',lastOpenedAt:'2026-03-17T00:00:00.000Z'});
  assert.deepEqual(mergeOpeningTimes(next,first), next);
  assert.deepEqual(cleanOpeningTimes(null), {});
  assert.deepEqual(cleanOpeningTimes({'trace-a':{firstOpenedAt:'invalid',lastOpenedAt:'invalid'}}), {});
});
test('historical data has no fabricated times and supports more than 500 identifiers', () => {
  assert.deepEqual(personalExport('a',[{id:'old',kind:'trace'}],{},[]).readingTime, {});
  assert.equal(cleanIds(Array.from({length:650},(_,i)=>`trace-${i}`)).length,650);
  assert.deepEqual(cleanIds(['ok','ok','../private',null]),['ok']);
});
test('readable exports follow the chosen language and retain source links without private fields', () => {
  const data=personalExport('test-pass', [{id:'a',kind:'period-article',titleZh:'中文题名',titleEn:'English title',sourceUrl:'https://example.org/a'}],recordOpening({},'trace-a','2026-03-16T00:00:00Z'),[{id:'w',message:'Original visitor words',contact:'PRIVATE_EMAIL',participantKey:'PRIVATE_KEY'}]);
  const en=personalExportMarkdown(data,'en',{total:1,images:0,articles:1},'No traces yet.');
  const zh=personalExportMarkdown(data,'zh',{total:1,images:0,articles:1},'还没有足迹。');
  assert.match(en,/### English title/);assert.match(en,/First opened: 2026-03-16T00:00:00.000Z/);assert.match(en,/https:\/\/example.org\/a/);
  assert.match(zh,/### 中文题名/);assert.match(zh,/首次打开: 2026-03-16T00:00:00.000Z/);
  assert.match(en,/Original visitor words/);assert.doesNotMatch(en+zh,/PRIVATE_EMAIL|PRIVATE_KEY/);
  assert.doesNotMatch(en,/用户码|阅读足迹|最近打开/);
  const old=personalExportMarkdown(personalExport('old',[{id:'old',kind:'trace'}],{},[]),'en',{total:1,images:0,articles:0},'None');
  assert.match(old,/First opened: Unknown/);
});

test("readable exports distinguish missing records and use audience labels without changing data keys", () => {
  const counts = {total: 2, images: 0, articles: 1};
  const data = personalExport("test", [{kind: "period-article", id:"1"}, {kind:"film", id:"main"}], {}, []);
  for (const locale of ["zh", "en"]) {
    const hasItems = personalExportMarkdown(data, locale, counts, "empty witnesses");
    assert.match(hasItems, locale === "zh" ? /类型: 日期文章/ : /Type: Article by date/);
    assert.match(hasItems, locale === "zh" ? /为三月的第三个星期作见证/ : /Bearing witness to the third week of March/);
    assert.doesNotMatch(hasItems, /period-article|用户码/);
    const noItems = personalExportMarkdown(personalExport("test", [], {}, []), locale, counts, "empty witnesses", "partial");
    assert.match(noItems, locale === "zh" ? /还没有阅读足迹/ : /No reading history/);
    assert.match(noItems, /partial/);
    assert.doesNotMatch(noItems, /empty witnesses/);
  }
  assert.equal(data.browsingData[0].kind, "period-article");
});
