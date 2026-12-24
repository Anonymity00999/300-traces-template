import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { captionAt, captionTime, parseSubtitles } from "../app/caption-logic.ts";
import { audioDuration, periodAudioUrl, filmForLocale, visibleSourceLabel, transcriptReadingText } from "../app/media.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { audioLicences } from "../build/audio-licences.ts";
import { MEDIA_ALTERNATIVES, mediaTextAssets, audioCaptionSource } from "../app/data/media-alternatives.ts";
import { DEFAULT_READING_PREFERENCES, normalizeReadingPreferences, ordinaryEntryPreferences } from "../app/accessibility-logic.ts";
import { descriptionSync, filmTime } from "../app/film-logic.ts";
import { FILM_DESCRIPTION_CUES, FILM_DESCRIPTION_AUDIO } from "../app/data/film-description.ts";

test("all sound records have paired text and exact provenance, including the China and world expansion", () => {
  assert.equal(PERIOD_AUDIO.length, 40);
  for (const audio of PERIOD_AUDIO) {
    const alt = MEDIA_ALTERNATIVES[audio.id];
    assert.ok(alt, audio.id);
    assert.ok(alt.textZh.length >= 30 && alt.textEn.length >= 80, audio.id);
    assert.doesNotMatch(alt.textZh + alt.textEn, /暂缺|待补|\bnot available\b|\bpending\b|\bunavailable\b/i);
    assert.equal(alt.sourceUrl, audio.sourceUrl, audio.id + " exact item source");
    assert.ok(alt.sourceLabel && alt.evidence && alt.kind);
    if (["programme-summary", "event-preview"].includes(alt.kind)) {
      assert.equal(alt.transcriptUrl, undefined, "A synopsis never masquerades as a transcript");
      assert.equal(alt.subtitlesUrl, undefined, "A synopsis never invents a synchronized track");
    }
  }
});

test("publisher streams use evidenced HTTPS routes without unlicensed download copies", () => {
  const approved = PERIOD_AUDIO.filter(e => e.status === "approved");
  assert.equal(approved.length, 37);
  assert.equal(approved.filter(e => e.publisherStream).length, 21);
  for (const entry of approved.filter(e => e.publisherStream)) {
    assert.ok(periodAudioUrl(entry), entry.id);
    assert.match(entry.publisherStream.evidenceUrl, /^https:\/\//);
    assert.equal(entry.downloadUrl, undefined, "No unlicensed download copy: " + entry.id);
  }
  assert.equal(periodAudioUrl({publisherStream:{url:"https://unreviewed.example/a.mp3",evidenceUrl:"https://example.org/"}}), "");
  assert.equal(periodAudioUrl({publisherStream:{url:"http://tk.wavpub.com/a.mp3",evidenceUrl:"https://example.org/"}}), "");
  assert.equal(periodAudioUrl({publisherStream:{url:"https://person:secret@tk.wavpub.com/a.mp3",evidenceUrl:"https://example.org/"}}), "");
  assert.equal(periodAudioUrl({playbackUrl:"//example.org/file.mp3"}), "");
  assert.equal(periodAudioUrl({playbackUrl:"/period-audio/../private.mp3"}), "");
  assert.equal(periodAudioUrl({playbackUrl:"/period-audio/existing.mp3"}), "/period-audio/existing.mp3");
});

test("every day has a playable recording; previews are not passed off as recordings", () => {
  for (let day = 16; day <= 22; day++) assert.ok(PERIOD_AUDIO.some(e => e.date === `2026-03-${day}` && e.status === "approved" && periodAudioUrl(e)), String(day));
  assert.equal(PERIOD_AUDIO.find(e=>e.id==="mainland-cnr-sea-silk-reading-2026-03-19").status,"candidate");
  assert.equal(PERIOD_AUDIO.find(e=>e.id==="mainland-cnr-classics-reading-2026-03-22").status,"candidate");
  assert.equal(PERIOD_AUDIO.find(e=>e.id==="commons-red-star-terminal-2026-03-22").status,"candidate", "A 14 March field recording must not be presented as that week's on-location sound");
  assert.equal(PERIOD_AUDIO.find(e=>e.id==="shengdong-ai-fatigue-2026-03-16").date,"2026-03-16");
  assert.equal(PERIOD_AUDIO.find(e=>e.id==="weknownothing-spring-2026-03-17").date,"2026-03-17");
});

test("ordinary sound cards explain their contents in both languages without opaque titles or backstage labels", () => {
  const approved = PERIOD_AUDIO.filter(entry => entry.status === "approved");
  for (const entry of approved) {
    assert.ok(entry.noteZh.trim().length >= 10 && entry.noteEn.trim().length >= 30, entry.id + " has a real ordinary-mode introduction");
    assert.match(entry.titleZh, /[\u3400-\u9fff]/u, entry.id + " has an understandable Chinese title");
    assert.doesNotMatch(entry.titleEn + entry.noteEn + (entry.sourceLabelEn || entry.sourceLabel), /[\u3400-\u9fff]/u, entry.id + " has a fully English surface");
    assert.doesNotMatch(entry.sourceLabel + (entry.sourceLabelEn || ""), /CC[ -]BY|licen[cs]e/i, entry.id + " keeps required licences in Credits");
    assert.doesNotMatch(entry.noteZh + entry.noteEn, /穿过语言|另一种时间尺度|声音时间线|cultural audio trace|small technical voice|sound experiment/i);
    assert.doesNotMatch(entry.duration || "", /节目页面|来源页面|Programme page|Source page/);
  }
  const search = approved.find(entry => entry.id === "hpr4597-2026-03-17");
  assert.match(search.titleZh, /查找.*搜索工具/);
  assert.match(search.noteZh, /输入什么文字.*查找什么文字/);
  assert.doesNotMatch(search.titleZh + search.titleEn, /UNIX Curio #2/);
  assert.match(approved.find(entry => entry.id === "hpr4600-2026-03-20").titleZh, /神秘博士/);
  assert.match(approved.find(entry => entry.id === "sbs-for-the-culture-2026-03-19").titleZh, /粤菜/);
  assert.match(approved.find(entry => entry.id === "commons-de-finalduelle-2026-03-22").noteZh, /决赛对决/);
  assert.match(approved.find(entry => entry.id === "commons-de-frequenzgang-2026-03-22").noteZh, /不同音高/);
});

test("main film has aligned bilingual narration and sound cues from opening to closing", () => {
  const alt = MEDIA_ALTERNATIVES["main-film"];
  assert.equal(alt.captionCoverage, "narration-and-sound");
  const tracks = ["zh", "en"].map(locale => {
    const asset = mediaTextAssets(alt, locale);
    assert.equal(asset.language, locale);
    const text = fs.readFileSync(new URL("../public" + asset.transcriptUrl, import.meta.url), "utf8");
    const cues = parseSubtitles(fs.readFileSync(new URL("../public" + asset.subtitlesUrl, import.meta.url), "utf8"));
    assert.ok(text.length > 200);
    assert.equal(cues.length, 27);
    assert.equal(cues.filter(c => c.text.startsWith("[")).length, 14);
    assert.equal(cues.filter(c => !c.text.startsWith("[")).length, 13);
    assert.equal(cues[0].start, 0);
    assert.equal(cues.at(-1).end, 243.88);
    assert.ok(cues.every((c,i) => c.end > c.start && c.start >= 0 && c.end < 244 && (!i || c.start >= cues[i-1].end)));
    return cues;
  });
  assert.deepEqual(tracks[0].map(c => [c.start,c.end]), tracks[1].map(c => [c.start,c.end]));
  assert.equal(captionAt(tracks[1], 70)?.text, "we have already lost.");
  assert.match(captionAt(tracks[1], 5)?.text, /ambient sound/);
  assert.match(captionAt(tracks[1], 110)?.text, /Waves/);
  assert.match(captionAt(tracks[0], 205)?.text, /海浪/);
  assert.match(captionAt(tracks[1], 240)?.text, /silent/);
});

test("music and environmental recordings describe sounds without hosting or upload commentary", () => {
  const music = MEDIA_ALTERNATIVES["john-philip-sousa-2026-03-21"];
  const terminal = MEDIA_ALTERNATIVES["commons-red-star-terminal-2026-03-22"];
  assert.match(music.textZh, /钢琴/);
  assert.match(music.textEn, /piano/);
  assert.match(terminal.textZh, /人声/);
  assert.match(terminal.textEn, /voices/);
  for (const audio of PERIOD_AUDIO) {
    assert.doesNotMatch(audio.noteZh + audio.noteEn, /上传|播放副本|公版|可分享授权|原站|负责播放|upload|public domain|share-alike licence|playback stays|playback and rights|web playback copy|external player is unreachable/i);
  }
  for (const alt of [music,terminal]) {
    assert.doesNotMatch(alt.textZh+alt.textEn, /上传|公版|授权|upload|public domain|licen[cs]e/i);
    assert.match(alt.sourceLabel, /Wikimedia Commons · CC BY-SA/);
  }
  const reader = fs.readFileSync(new URL("../app/period-sound.tsx",import.meta.url),"utf8");
  assert.match(reader, /entry\.noteEn\s*:\s*entry\.noteZh/);
});

test("bilingual text does not remove the existing five English source transcripts", () => {
  for (let episode=4596; episode<=4600; episode++) {
    const id = `hpr${episode}-2026-03-${episode-4580}`;
    assert.equal(mediaTextAssets(MEDIA_ALTERNATIVES[id], "zh").language, "zh");
    assert.equal(mediaTextAssets(MEDIA_ALTERNATIVES[id], "zh").transcriptUrl, `/accessibility/transcripts/hpr${episode}.zh.txt`);
    assert.equal(mediaTextAssets(MEDIA_ALTERNATIVES[id], "en").transcriptUrl, `/accessibility/transcripts/hpr${episode}.txt`);
  }
});

test("every registered HPR transcript has real text and timed subtitles, not an empty redirect or HTML error", () => {
  for (let episode = 4596; episode <= 4600; episode++) {
    const prefix = fileURLToPath(new URL(`../public/accessibility/transcripts/hpr${episode}`, import.meta.url));
    const transcript = fs.readFileSync(prefix + ".txt", "utf8");
    const subtitles = fs.readFileSync(prefix + ".srt", "utf8");
    assert.ok(transcript.length > 500, `hpr${episode}: nonempty full source text`);
    assert.doesNotMatch(transcript, /<!doctype|<html|access denied/i);
    assert.match(transcript, new RegExp(`Hacker Public Radio Episode ${episode}`, "i"));
    const cues = [...subtitles.matchAll(/(\d{2}:\d{2}:\d{2},\d{3}) --> (\d{2}:\d{2}:\d{2},\d{3})/g)];
    assert.ok(cues.length > 10, `hpr${episode}: actual caption sequence`);
    for (const cue of cues) assert.ok(cue[1] < cue[2], `hpr${episode}: caption ends after it starts`);
  }
});

test("five complete Chinese HPR translations preserve every source cue and timing", () => {
  for (let episode = 4596; episode <= 4600; episode++) {
    const prefix = fileURLToPath(new URL(`../public/accessibility/transcripts/hpr${episode}`, import.meta.url));
    const source = parseSubtitles(fs.readFileSync(prefix + ".srt", "utf8"));
    const translated = parseSubtitles(fs.readFileSync(prefix + ".zh.srt", "utf8"));
    const text = fs.readFileSync(prefix + ".zh.txt", "utf8");
    assert.equal(translated.length, source.length, `hpr${episode}: complete cue coverage`);
    assert.deepEqual(translated.map(c => [c.start, c.end]), source.map(c => [c.start, c.end]));
    assert.ok(translated.every(c => c.text.trim()), `hpr${episode}: no empty translation`);
    assert.ok(text.length > 1000);
    assert.match(text, /CC BY-SA 4.0/);
    assert.doesNotMatch(text, /public\/accessibility|翻译依据：|翻译所据/);
  }
});

test("subtitle parsing keeps cues safe and handles CRLF, BOM, gaps and malformed blocks", () => {
  const cues = parseSubtitles("\uFEFF1\r\n00:00:01,000 --> 00:00:03,250\r\nHello <b>world</b>\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nNext line\r\n\r\n3\r\n00:70:00,000 --> 00:70:02,000\r\nInvalid\r\n\r\n4\r\n00:00:08,000 --> 00:00:07,000\r\nReversed");
  assert.deepEqual(cues, [{ start: 1, end: 3.25, text: "Hello world" }, { start: 4, end: 5, text: "Next line" }]);
  assert.equal(captionAt(cues, 0), undefined);
  assert.equal(captionAt(cues, 1)?.text, "Hello world");
  assert.equal(captionAt(cues, 3.25), undefined);
  assert.equal(captionAt(cues, 4)?.text, "Next line");
  assert.equal(captionAt(cues, NaN), undefined);
  assert.equal(captionTime(65.5), "1:05");
});

test("all source subtitles parse into positive, ordered cues", () => {
  for (let episode = 4596; episode <= 4600; episode++) {
    const cues = parseSubtitles(fs.readFileSync(new URL(`../public/accessibility/transcripts/hpr${episode}.srt`, import.meta.url), "utf8"));
    assert.ok(cues.length > 10);
    assert.ok(cues.every((cue, index) => cue.end > cue.start && (!index || cue.start >= cues[index - 1].start)));
  }
});

test("the film follows the interface language and never crosses over if its URL is absent", () => {
  const vimeo = "https://vimeo.com/1219703266", bilibili = "https://www.bilibili.com/video/BVexample";
  assert.deepEqual(filmForLocale("zh", vimeo, bilibili), { route: "bilibili", platform: "哔哩哔哩", sourceUrl: bilibili });
  assert.deepEqual(filmForLocale("en", vimeo, bilibili), { route: "vimeo", platform: "Vimeo", sourceUrl: vimeo });
  assert.deepEqual(filmForLocale("zh", vimeo, bilibili, "vimeo"), { route: "vimeo", platform: "Vimeo", sourceUrl: vimeo });
  assert.deepEqual(filmForLocale("en", vimeo, bilibili, "bilibili"), { route: "bilibili", platform: "Bilibili", sourceUrl: bilibili });
  assert.equal(filmForLocale("zh", vimeo, "").sourceUrl, "");
  assert.equal(filmForLocale("en", "", bilibili).sourceUrl, "");
});

test("audio metadata follows the selected language", () => {
  assert.equal(audioDuration("28分09秒", "en"), "28 min 09 sec");
  assert.equal(audioDuration("40分钟", "en"), "40 min");
  assert.equal(audioDuration("节目页面", "en"), "Programme page");
  assert.equal(audioDuration("28分09秒", "zh"), "28分09秒");
});

test("the opening clock does not announce decorative dial numbers", () => {
  const source = fs.readFileSync(new URL("../app/reader-clock.tsx", import.meta.url), "utf8");
  assert.match(source, /className="startup-clock"[^>]*aria-hidden="true"/);
});

test("media alternatives are opt-in, collapsed and lazy; ordinary mode has no auxiliary downloads", () => {
  const media = fs.readFileSync(new URL("../app/media-accessibility.tsx", import.meta.url), "utf8");
  assert.equal(DEFAULT_READING_PREFERENCES.captions, false);
  assert.equal(DEFAULT_READING_PREFERENCES.enabled, false);
  assert.equal(normalizeReadingPreferences({enabled:false,captions:true,contrast:true}).enabled,false);
  assert.equal(normalizeReadingPreferences({captions:true}).enabled,true);
  assert.equal(normalizeReadingPreferences({enabled:true}).captions, true, "Legacy opt-in remains respected");
  assert.equal(normalizeReadingPreferences({enabled:true,captions:false}).captions, false);
  assert.equal(normalizeReadingPreferences(null).textSize,"standard");
  assert.match(media, /if \(!preferences.enabled\) return null/);
  assert.match(media, /useMediaText\(assets\?\.transcriptUrl, preferences.enabled && open, retry\)/);
  assert.match(media, /useMediaText\(assets\?\.subtitlesUrl, preferences.enabled && open && timed, retry\)/);
  assert.match(media, /controls controlsList="nodownload" preload="none"/);
});

test("accessibility keeps necessary controls and recording licences are separate from the reading page", () => {
  const controls = fs.readFileSync(new URL("../app/accessibility.tsx",import.meta.url),"utf8");
  const licences = audioLicences();
  assert.doesNotMatch(controls, /增强对比度|Higher contrast|专注阅读|Focused reading/);
  assert.deepEqual(Object.keys(DEFAULT_READING_PREFERENCES).sort(), ["captions","enabled","reduceMotion","textSize"]);
  const migrated=normalizeReadingPreferences({ enabled:true,contrast:true,readingMode:true,textSize:"larger",captions:false });
  assert.deepEqual(migrated,{enabled:true,captions:false,reduceMotion:false,textSize:"larger"});
  assert.equal(normalizeReadingPreferences({contrast:true,readingMode:true}).enabled,false);
  for (const item of PERIOD_AUDIO.filter(entry => entry.license)) {
    if (item.status !== "approved") {
      assert.ok(!licences.includes(item.sourceUrl), item.id);
      continue;
    }
    for (const field of [item.titleZh, item.titleEn, item.creator, item.sourceUrl, item.license,
      item.licenseUrl, item.adaptation?.zh, item.adaptation?.en].filter(Boolean)) {
      assert.ok(licences.includes(field), item.id);
    }
    assert.ok(item.creator && item.licenseUrl,item.id);
    assert.doesNotMatch(visibleSourceLabel(item.sourceLabel),/CC[ -]BY|Public domain/i);
  }
  assert.equal(visibleSourceLabel("Gnissah · Wikimedia Commons · CC BY-SA 3.0"),"Gnissah · Wikimedia Commons");
  const downloaded=fs.readFileSync(new URL("../public/accessibility/transcripts/hpr4596.zh.txt",import.meta.url),"utf8");
  assert.match(downloaded,/原作及本译文许可：/);
  assert.doesNotMatch(transcriptReadingText(downloaded),/原作及本译文许可：/);
  assert.match(transcriptReadingText(downloaded),/许可证为 CC BY-SA/,'Original spoken metadata remains verbatim');
});

test("every entry starts ordinary even when an older version saved an active or inferred mode", () => {
  for (const value of [null, {enabled:true}, {captions:true}, {textSize:'larger'}, {reduceMotion:true}, {enabled:true,captions:true,textSize:'larger',reduceMotion:true,contrast:true,readingMode:true}]) {
    const initial=ordinaryEntryPreferences(value);
    assert.equal(initial.enabled,false);
    assert.deepEqual(Object.keys(initial).sort(),['captions','enabled','reduceMotion','textSize']);
  }
});

test("saving an active visit retains options without enabling another tab or mutating live state", () => {
  const active={enabled:true,captions:false,textSize:'larger',reduceMotion:true};
  const stored=ordinaryEntryPreferences(active);
  assert.deepEqual(stored,{...active,enabled:false});
  assert.equal(active.enabled,true);
  assert.deepEqual(ordinaryEntryPreferences(stored),stored);
});

test("history restoration resets activation, not tab visibility or the reader's options", () => {
  const controls=fs.readFileSync(new URL('../app/accessibility.tsx',import.meta.url),'utf8');
  assert.match(controls,/if \(event.persisted\) setPreferences\(previous => \(\{ \.\.\.previous, enabled: false \}\)\)/);
  assert.match(controls,/removeEventListener\("pageshow", entry\)/);
  assert.doesNotMatch(controls,/addEventListener\("visibilitychange"/);
  assert.equal((controls.match(/JSON.stringify\(ordinaryEntryPreferences\(/g)||[]).length,2);
});

test("deferred initial dialog focus never steals focus already moved inside the dialog", () => {
  const controls=fs.readFileSync(new URL('../app/accessibility.tsx',import.meta.url),'utf8');
  assert.match(controls,/const frame = requestAnimationFrame\(\(\) => \{\s*if \(!dialog.contains\(document.activeElement\)\) \(targets\(\)\[0\] \|\| dialog\).focus/);
});

test("feedback fields retain visible optional notes and accessible validation", () => {
 const view=fs.readFileSync(new URL("../app/use-feedback.tsx",import.meta.url),"utf8");

 assert.doesNotMatch(view,/data-field-note|novalidate/i);
 assert.match(view,/role="radiogroup"[^>]*aria-required="true"/);
 assert.match(view,/feedback-contact-error/);
 assert.match(view,/aria-describedby=/);
});

test("the local film clock serves playback controls only while ready and cleans up", () => {
  const reader = fs.readFileSync(new URL("../app/film-player.tsx",import.meta.url),"utf8");
  assert.match(reader, /if \(route !== "vimeo" \|\| frameState !== "ready"\) return;/);
  assert.match(reader, /setInterval\(readClock, 500\)/);
  assert.match(reader, /clearInterval\(clock\)/);
  assert.match(reader, /document.visibilityState !== "hidden"/);
});

test("audio description rejects invalid clocks and follows pause, buffering, seeking and rates", () => {
  for(const value of [NaN,Infinity,-1,"5",null,undefined,250]) assert.equal(filmTime(value),undefined);
  assert.equal(filmTime(244),243.8827);
  const state={seconds:75,playing:true,buffering:false,rate:1};
  assert.equal(descriptionSync(state,74).seek,true);
  assert.equal(descriptionSync(state,74.8).seek,false);
  assert.equal(descriptionSync({...state,playing:false},75).play,false);
  assert.equal(descriptionSync({...state,buffering:true},75).play,false);
  assert.equal(descriptionSync({...state,rate:5},75).rate,2);
});

test("fullscreen owns captions and accessible controls; described audio is opt-in and fail-safe", () => {
  const source=fs.readFileSync(new URL("../app/film-player.tsx",import.meta.url),"utf8");
  assert.match(source,/event.origin !== FILM_ORIGIN \|\| event.source !== iframe.current\?\.contentWindow/);
  assert.match(source,/useModalDialog\(viewport, expanded, closeViewer\)/);
  assert.doesNotMatch(source,/\.requestFullscreen\(/);
  assert.match(source,/<figure role="presentation"/);
  assert.match(source,/<figcaption role="presentation"/);
  assert.doesNotMatch(source,/allowFullScreen/);
  assert.match(source,/setTimeout\(failDescription, 15000\)/);
  assert.match(source,/sourceMuted \|\| !audioReady/);
  assert.match(source,/removeAttribute\("src"\)/);
});

test("described film has real paired sound assets and non-overlapping captions, without covering sustained narration", () => {
  assert.equal(FILM_DESCRIPTION_CUES.length,10);
  for(const c of FILM_DESCRIPTION_CUES){
    assert.ok(c.zh.length>10&&c.en.length>25);
    assert.ok(c.end<=67.5||c.start>=104,'Descriptions do not talk over original narration');
  }
  for(const locale of ['zh','en']){
    const file=new URL('../public'+FILM_DESCRIPTION_AUDIO[locale],import.meta.url);
    assert.ok(fs.statSync(file).size>2000000&&fs.statSync(file).size<4000000);
    const cues=parseSubtitles(fs.readFileSync(new URL(`../public/accessibility/film-description/main-film-described.${locale}.srt`,import.meta.url),'utf8'));
    assert.equal(cues.length,locale==='zh'?41:38);
    assert.equal(cues.at(-1).end,243.88);
    assert.ok(cues.every((c,i)=>c.end>c.start&&(!i||c.start>=cues[i-1].end)));
    assert.equal(cues.filter(c=>c.text.startsWith(locale==='zh'?'[音频描述]':'[Audio description]')).length,10);
  }
});

test("the player only offers CC for genuine timed pairs on playable items", () => {
  const items = PERIOD_AUDIO.filter(entry => entry.status === "approved");
  assert.ok(items.some(entry => entry.publisherStream));
  for (const item of items) {
    const source = audioCaptionSource(item.id);
    const alt = MEDIA_ALTERNATIVES[item.id];
    assert.equal(Boolean(source), Boolean(periodAudioUrl(item)), item.id);
    if (item.publisherStream) {
      assert.equal(source.kind, "files");
      assert.equal(source.automatic, true);
      assert.notEqual(source.zh, source.en);
    }
    if (!source) continue;
    assert.ok(periodAudioUrl(item), item.id);
    if (source.kind === "files") {
      const [zh, en] = [source.zh, source.en].map(path => {
        assert.match(path, /^\/accessibility\/transcripts\/[\w.-]+\.srt$/);
        return parseSubtitles(fs.readFileSync(new URL("../public" + path, import.meta.url), "utf8"));
      });
      assert.ok(zh.length && zh.every(cue => cue.text.trim()));
      assert.ok(en.length && en.every(cue => cue.text.trim()));
      if (source.automatic) {
        assert.ok(zh.length > 1 && zh.every(cue => cue.text !== alt.textZh));
        assert.ok(en.every(cue => cue.text !== alt.textEn));
        for (const [i, cue] of zh.entries()) {
          assert.ok(cue.start >= (i ? zh[i - 1].end : 0), item.id + " #" + i);
          assert.equal(captionAt(zh, cue.start), cue);
        }
      }
      assert.deepEqual(zh.map(x => [x.start, x.end]), en.map(x => [x.start, x.end]));
    } else {
      for (const [i, cue] of source.cues.entries()) {
        assert.ok(cue.zh.trim() && cue.en.trim() && cue.end > cue.start);
        assert.ok(cue.start >= (i ? source.cues[i - 1].end : 0));
        assert.equal(captionAt(source.cues, cue.start), cue);
      }
    }
  }
});

test("pronunciations and music use their own sound cues", () => {
  for (const [slug, word] of [["finalduelle", "Finalduelle"], ["frequenzgang", "Frequenzgang"]]) {
    const pair = audioCaptionSource("commons-de-" + slug + "-2026-03-22");
    const cue = captionAt(pair.cues, 1);
    assert.ok(cue.zh.includes(word) && cue.en.includes(word));
    assert.equal(cue.end, 2.3);
  }
  const music = audioCaptionSource("john-philip-sousa-2026-03-21").cues;
  assert.match(captionAt(music, 1).zh, /钢琴/);
  assert.match(captionAt(music, 109).en, /high notes and low chords/);
  assert.match(captionAt(music, 151).zh, /重音/);
  assert.equal(captionAt(music, 154), undefined);
});

test("the public catalogue distinguishes recordings, summary cards and archived tracks", () => {
  const { sounds, documentationReview } = JSON.parse(
    fs.readFileSync(new URL("../materials/catalog.json", import.meta.url), "utf8"),
  );
  const review = documentationReview.soundRouteReview;
  const approved = PERIOD_AUDIO.filter(e => e.status === "approved");
  const textOnly = approved.filter(e => !periodAudioUrl(e));
  assert.equal(approved.length, review.approved);
  assert.equal(approved.filter(e => e.alternatePage).length, review.alternatePages);
  assert.equal(approved.filter(e => e.playbackUrl).length, sounds.localFiles);
  assert.equal(approved.filter(e => e.publisherStream).length, sounds.publisherHosted);
  assert.equal(approved.length - textOnly.length, review.configuredInPage);
  assert.equal(textOnly.length, 8);
  assert.equal(textOnly.length, review.sourcePageOnly);
  assert.equal(textOnly.filter(e => e.listing).length, review.exactEditionTitles);
  assert.deepEqual(textOnly.filter(e => !e.listing).map(e => e.id).sort(), [...review.retiredStreams].sort());
  for (const e of textOnly) {
    assert.equal(MEDIA_ALTERNATIVES[e.id].kind, "programme-summary");
    assert.equal(audioCaptionSource(e.id), undefined, e.id);
    assert.equal(e.alternatePage, undefined, e.id);
  }
  assert.deepEqual(textOnly.filter(e => e.listing?.kind === "cctv").map(e => [e.sourceDate, e.listing.time]), [
    ["2026-03-16", "19:00"], ["2026-03-17", "07:00"], ["2026-03-18", "18:00"],
    ["2026-03-20", "12:00"], ["2026-03-21", "19:00"],
  ]);
  const interview = textOnly.find(e => e.listing?.kind === "nga");
  assert.equal(interview.sourceDate, "2026-03-20");
  assert.equal(interview.listing.title, "Wear & Tear: Blaklash");
});
