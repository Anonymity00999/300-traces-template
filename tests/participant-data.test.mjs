import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanIds, cleanOpeningTimes, mergeOpeningTimes, recordOpening, ownLocalWitnesses, personalExport, personalExportMarkdown, personalExportFile, exportFormats } from '../app/participant-data.ts';
import { nextScratchTime, openedScratchFilms, revealedScratchFilm } from '../app/data/scratch-films.ts';
import { PERIOD_EVENTS } from '../app/data/period-events.ts';
import { RETIRED_EVENTS } from '../app/data/retired-events.ts';

test("event history keeps distinct IDs and only the fields needed for downloads", () => {
  const ids = [...PERIOD_EVENTS, ...RETIRED_EVENTS].map(event => event.id);
  assert.equal(new Set(ids).size, ids.length, "Never reuse a retired event ID");
  for (const event of RETIRED_EVENTS) {
    assert.deepEqual(Object.keys(event).sort(), ["id", "sourceUrl", "titleEn", "titleZh"]);
    assert.ok(event.titleZh.trim() && event.titleEn.trim());
    assert.equal(new URL(event.sourceUrl).protocol, "https:");
  }
});

test('legacy passes keep the first scratch choice until an explicit reset', () => {
  assert.equal(revealedScratchFilm(new Set()), undefined);
  assert.equal(revealedScratchFilm(new Set(['film-film-two']))?.id, 'film-two');
  assert.equal(revealedScratchFilm(new Set(['film-film-two','film-film-one']))?.id, 'film-two');
  assert.equal(revealedScratchFilm(new Set(['film-main'])), undefined);
});
test("a reset covers earlier films without erasing their openings or revealing a stale choice", () => {
  const ids = new Set(["film-main", "film-film-two", "film-film-one"]);
  const times = recordOpening({}, "film-film-two", "2026-03-19T08:00:00.000Z");
  const reset = "2026-03-19T08:00:00.000Z";
  assert.equal(revealedScratchFilm(ids, times, reset), undefined);
  assert.deepEqual(openedScratchFilms(ids).map(f => f.id), ["film-two", "film-one"]);
  const newer = recordOpening(times, "film-film-one", "2026-03-20T08:00:00.000Z");
  assert.equal(revealedScratchFilm(ids, newer, reset)?.id, "film-one");
  const both = recordOpening(newer, "film-film-two", "2026-03-21T08:00:00.000Z");
  assert.equal(revealedScratchFilm(ids, both, reset)?.id, "film-two");
  const again = nextScratchTime(both, reset);
  assert.equal(revealedScratchFilm(ids, both, again), undefined);
  assert.ok(nextScratchTime(both, again) > again);
});
test('personal archive core keeps public status and strips operational/private fields', () => {
  const data = personalExport('test-code', [{ id:'a', kind:'trace', sourceUrl:'https://example.org/a', excerptZh:'not needed', metadata:'secret' }], {}, [{ id:'w', url:'https://example.org', contact:'private', participantKey:'secret', status:'pending', metadata:{} }]);
  assert.deepEqual(Object.keys(data), ['userCode','browsingData','readingTime','witnesses']);
  assert.deepEqual(data.witnesses, [{id:'w',url:'https://example.org',status:'pending'}]);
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

test("each format uses the same pass, contributions and opening dates without private fields", () => {
  const data = personalExport(
    "local-pass",
    [
      {
        id: "a",
        kind: "period-article",
        titleZh: "中文题名",
        titleEn: "English title",
        metadata: "PRIVATE_METADATA",
      },
    ],
    recordOpening({}, "trace-a", "2026-03-16T00:00:00Z"),
    [
      {
        id: "w",
        message: "保留这段话",
        caption: "说明文字",
        contact: "PRIVATE_CONTACT",
        participantKey: "PRIVATE_KEY",
      },
    ],
  );
  const args = [data, "zh", { total: 1, images: 0, articles: 1 }, "没有见证。"];
  const types = {
    txt: "text/plain",
    html: "text/html",
    csv: "text/csv",
    md: "text/markdown",
    json: "application/json",
  };
  assert.deepEqual(exportFormats, Object.keys(types));
  for (const format of exportFormats) {
    const { content, mime } = personalExportFile(format, ...args);
    assert.equal(mime, types[format] + ";charset=utf-8");
    for (const value of ["local-pass", "中文题名", "2026-03-16T00:00:00.000Z", "保留这段话", "说明文字"]) {
      assert.ok(content.includes(value), format + " missing " + value);
    }
    assert.doesNotMatch(content, /PRIVATE_/);
    if (format === "json") {
      const { id, ...entry } = data.witnesses[0];
      assert.equal(id, "w");
      assert.deepEqual(JSON.parse(content), { ...data, witnesses: [entry] });
    }
    else assert.doesNotMatch(content, /English title/);
    if (format === "txt") assert.doesNotMatch(content, /^(?:#+|-) /m);
    if (format === "md") assert.equal(content, personalExportMarkdown(...args));
  }
});

test("readable archive formats flag a partial export separately from empty data", () => {
  const counts = { total: 0, images: 0, articles: 0 };
  for (const format of ["txt", "md", "csv", "html"]) {
    const data = personalExport("local-pass", [], {}, []);
    const empty = personalExportFile(format, data, "en", counts, "No contributions.").content;
    assert.match(empty, /No reading history yet./);
    assert.match(empty, /No contributions./);
    const partial = personalExportFile(
      format,
      data,
      "en",
      counts,
      "No contributions.",
      "Local records only.",
    ).content;
    assert.match(partial, /Local records only./);
    assert.doesNotMatch(partial, /No contributions/);
  }
});

test("CSV quotes multiline text and neutralizes formula prefixes without changing the source", () => {
  const message = ' \t=1+2,"quoted"\r\n中文';
  const data = personalExport("local-pass", [{ id: "a", kind: "trace", titleEn: "+1" }], {}, [
    { id: "w", message, title: "@name", reason: "-1", excerpt: "＝42" },
  ]);
  const { content } = personalExportFile("csv", data, "en", { total: 1, images: 0, articles: 0 }, "None");
  assert.ok(content.startsWith('\uFEFF"Section","Title"'));
  assert.ok(content.includes(`"' \t=1+2,""quoted""\r\n中文"`));
  for (const value of ["+1", "@name", "-1", "＝42"]) assert.ok(content.includes(`"'${value}"`));
  assert.equal(data.witnesses[0].message, message);
});

test("offline HTML treats submitted markup as text and makes only web URLs clickable", () => {
  const data = personalExport(
    "local-pass",
    [{ id: "x", kind: "image", titleEn: "<img src=x>", imageUrl: "https://example.org/a?x=1&y=2" }],
    {},
    [{ id: "w", title: "</h3><script>", message: "<iframe>", url: "javascript:void(0)" }],
  );
  const { content } = personalExportFile("html", data, "en", { total: 1, images: 1, articles: 0 }, "None");
  assert.match(content, /default-src 'none'/);
  assert.match(content, /&lt;img src=x&gt;/);
  assert.match(content, /&lt;iframe&gt;/);
  assert.match(content, /First opened<\/dt><dd>Unknown/);
  assert.deepEqual(
    [...content.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
    ["https://example.org/a?x=1&amp;y=2"],
  );
  assert.doesNotMatch(content, /<(?:script|iframe|img|link|object|embed)\b/i);
});
