import assert from "node:assert/strict";
import { access, readFile, stat } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

import { PERIOD_IMAGES } from "../app/data/period-images.ts";
import { PERIOD_AUDIO } from "../app/data/period-audio.ts";
import { PERIOD_EVENTS } from "../app/data/period-events.ts";
import { resolvePageCopy } from "../app/page-copy.ts";
import { initialReaderLocale } from "../app/reader-labels.ts";
import { normalizeRelatedLinks } from "../app/data/site-settings.ts";
import { openingLink } from "../app/opening-link.ts";

test("new visitors start in Chinese and the passage opens in Chinese even for English readers", () => {
  for (const saved of [null, "", "invalid", "zh"]) assert.equal(initialReaderLocale(saved), "zh");
  assert.equal(initialReaderLocale("en"), "en");
  assert.equal(initialReaderLocale("en", true), "zh");
});

test("only primary and middle opening gestures count, once each", () => {
  const calls = [];
  const item = openingLink(() => calls.push("open"));
  item.onClick();
  assert.equal(calls.length, 1);
  item.onAuxClick({ button: 2 });
  assert.equal(calls.length, 1);
  item.onAuxClick({ button: 1 });
  assert.equal(calls.length, 2);
});

test("both languages keep authored titles while old settings cannot reintroduce withdrawn copy", async () => {
  const { settings } = JSON.parse(await source("app/data/public-snapshot.json"));
  for (const locale of ["zh", "en"]) {
    const zh = locale === "zh";
    const t = resolvePageCopy(locale, {
      ...settings[locale],
      open: "old",
      periodIntro: "retired",
      periodSoundNote: "retired",
      periodSoundOpen: "View source",
      mediaLoading: zh ? "影像正在靠近…" : "Loading the film…",
      submitIntro: "legacy",
      progressScope: "old",
      intro: "old",
      materialsSourceNote: "unwanted",
      randomField: "unknown",
    });
    assert.equal(t.headingLead, settings[locale].headingLead);
    assert.equal(t.linksOpen, zh ? "穿梭" : "Open link");
    assert.equal(t.submitTitle, zh ? "反馈" : "Feedback");
    assert.equal(t.secondaryTitle, zh ? "友情链接" : "Related links");
    assert.equal(t.periodSoundOpen, zh ? "穿梭" : "Open");
    assert.equal(t.mediaLoading, zh ? "加载中……首次加载速度可能偏慢。" : "Loading… This may take a little longer the first time.");
    const oldMessage = zh ? "视频较长，加载中……" : "Loading the film… This may take a moment.";
    assert.equal(resolvePageCopy(locale, { mediaLoading: oldMessage }).mediaLoading, t.mediaLoading);
    assert.equal(resolvePageCopy(locale, { mediaLoading: "Custom" }).mediaLoading, "Custom");
    for (const k of ["periodEventOpen", "periodImageOpen"])
      assert.equal(t[k], zh ? "穿梭" : "View source");
    assert.equal(t.open, zh ? "穿梭" : "Read original");
    for (const k of [
      "periodIntro",
      "periodSoundNote",
      "submitIntro",
      "materialsSourceNote",
      "mediaIntro",
    ])
      assert.equal(t[k], "");
    assert.equal(t.progressScope, resolvePageCopy(locale).progressScope, "Old settings must not replace the retention notice");
    assert.doesNotMatch([t.progressScope, t.passportRetention].join(" "), /30\s*(?:天|日|days?)|永久|forever/i);
    assert.match(t.progressScope, zh ? /保存期限.*回执码.*备份与导入/ : /how long.*Receipt code.*Backup and import/);
    assert.match(t.passportRetention, zh ? /离线.*JSON.*只含足迹.*未同步/ : /offline JSON.*only your reading history.*unsynced/);
    assert.equal(t.passportBackup, zh ? "选择导出格式" : "Choose an export format");
    assert.equal(t.personalExportIntro, undefined);
    assert.match(t.personalExportPartial, zh ? /投稿可能缺失/ : /submissions may be missing/);
    assert.match(t.personalExportEmpty, zh ? /这份文件/ : /This file/);
    assert.match(t.queued, zh ? /尚未确认送达.*重试发送/ : /haven’t confirmed delivery.*Retry sending/);
    assert.equal(t.passportIntro, zh ? "请勿与他人分享回执码。" : "Keep this code private.");
    assert.equal(t.intro, resolvePageCopy(locale).intro, "Stale settings must not change the provenance");
    if (zh) {
      assert.equal(t.intro, "我们追踪了 2026 年三月第三个星期在早安帖或晚间对战中打卡的村友，汇总了 Ta 们在知乎主页上的发言。");
    } else {
      assert.match(t.intro, /members of sooon village.*Good Morning.*evening challenges.*third week of March 2026.*their Zhihu profiles\.$/);
    }
    assert.doesNotMatch(t.intro, /所有|全部|每一位|\beveryone\b|\ball (?:the )?(?:posts|participants)\b/i);
    assert.equal(t.randomField, undefined);
  }
});

test("old settings cannot reintroduce editorial notes or replace delivery and sync states", async () => {
  const { settings } = JSON.parse(await source("app/data/public-snapshot.json"));
  const removed = ["status", "note", "periodImageNote", "periodEventsNote", "qrIntro", "translationNote", "mediaFallback", "receivedTitle", "linksIntro"];
  const protectedKeys = ["device", "progressScope", "feedbackMessage", "personalExportIntro", "personalExportPartial", "personalExportIncomplete", "personalExportEmpty", "passportIntro", "passportRetention", "passportBackup", "filmInvitation", "queued", "queuedTitle", "sent", "cloudWaiting", "cloudSynced", "periodImageTitle", "personalExported", "mediaUnavailable", "secondaryIntro", "participationIntro"];
  const stale = Object.fromEntries([...removed, ...protectedKeys].map(k => [k, "old workflow"]));
  for (const locale of ["zh", "en"]) {
    const t = resolvePageCopy(locale, { ...settings[locale], ...stale });
    for (const key of removed) assert.equal(t[key], undefined, key);
    for (const key of protectedKeys) assert.equal(t[key], resolvePageCopy(locale)[key], key);
    assert.equal(t.device, locale === "zh" ? "回执码" : "Receipt code");
    assert.equal(t.passportTitle, locale === "zh" ? "你的回执码" : "Your receipt code");
    assert.equal(t.personalExportIntro, undefined, "Old settings cannot restore the deleted export note");
    assert.equal(t.passportIntro, locale === "zh" ? "请勿与他人分享回执码。" : "Keep this code private.");
    assert.notEqual(t.sent, t.queuedTitle);
    if (locale === "en") {
      const en = resolvePageCopy("en", { ...settings.en, qr: "On-site QR", periodSoundPlay: "Play sound" });
      assert.equal(en.qr, "QR code");
      assert.equal(en.periodSoundPlay, "Play");
      assert.equal(en.met, "Your reading progress");
      assert.equal(en.footerRight, "");
      assert.equal(resolvePageCopy("en", { qr: "Scan here" }).qr, "Scan here");
      assert.equal(resolvePageCopy("zh", { qr: "扫码" }).qr, "扫码");
    }
    assert.equal(t.headingEmphasis, settings[locale].headingEmphasis);
  }
});

test("archived settings cannot bring the English-only acknowledgement back in Chinese", async () => {
  const { settings } = JSON.parse(await source("app/data/public-snapshot.json"));
  const en = resolvePageCopy("en", settings.en);
  assert.equal(en.countryTitle, "Acknowledgement of Country");
  assert.equal(en.countryText, settings.en.countryText);
  assert.equal(en.countryLinkText, "Official reference");
  const archived = Object.fromEntries(Object.entries(en).filter(([key]) => key.startsWith("country")));
  const zh = resolvePageCopy("zh", { ...settings.zh, ...archived });
  for (const key of Object.keys(archived)) {
    assert.equal(key in settings.zh, false);
    assert.equal(key in zh, false);
  }
});

test("the reading set covers all seven days and the local audio originals exist", async () => {
  const images = PERIOD_IMAGES.filter((i) => i.status === "approved");
  const sounds = PERIOD_AUDIO.filter((i) => i.status === "approved");
  assert.equal(images.length, 56);
  assert.equal(sounds.length, 37);
  assert.equal(PERIOD_EVENTS.length, 22);
  for (let day = 16; day <= 22; day++) {
    const date = "2026-03-" + day;
    assert.ok(images.filter((i) => i.date === date).length >= 7);
    assert.ok(sounds.some((i) => i.date === date));
    assert.ok(PERIOD_EVENTS.some((i) => i.date === date && i.status === "confirmed" && i.sourceUrl));
  }
  assert.ok(images.every((i) => i.altEn && i.captionEn && i.sourceDate));
  for (const basis of ["publication", "photograph"]) assert.ok(images.some((i) => i.dateBasis === basis));
  for (const host of ["www.interpol.int", "www.un.org"])
    assert.ok(PERIOD_IMAGES.some((i) => new URL(i.sourceUrl).hostname === host));
  const playable = PERIOD_AUDIO.filter((i) => i.playbackUrl);
  assert.ok(playable.length >= 8);
  assert.ok(PERIOD_AUDIO.every((i) => !("downloadUrl" in i)));
  for (const entry of playable) {
    assert.ok(entry.playbackUrl.startsWith("/period-audio/"));
    const asset = new URL("public" + entry.playbackUrl, root);
    await access(asset);
    assert.ok((await stat(asset)).size > 0);
  }
});
test("the HTML keeps the clock's dark first frame while the app script starts", async () => {
  const index = await source("index.html");
  const mainland = await source("mainland.html");

  for (const html of [index, mainland]) {
    assert.match(html, /<html lang="zh-CN">/);
    assert.match(html, /class="boot-fallback"[^>]*aria-label="加载中"/);
    assert.match(html, /background: #080c18/);
  }
});

test("public project materials are present without private credentials", async () => {
  const page = await source("app/secondary-section.tsx");
  const copy = await source("app/page-copy.ts");
  const materialsReadme = await source("public/project-materials/README.md");
  const architecture = await source("public/project-materials/architecture.md");
  const changelog = await source("public/project-materials/changelog.md");
  const references = await source("public/project-materials/art-direction-references.md");
  const vercel = await source("vercel.json");
  const worker = await source("worker/index.ts");

  assert.match(page, /project-materials-section/);
  assert.doesNotMatch(page, /音频许可|Audio licences|audio-licences\.txt/);
  assert.doesNotMatch(materialsReadme, /Source and audio licences|section links to the repository and the audio licences/);
  assert.match(page, /https:\/\/github\.com\/Anonymity00999\/300-traces-template/);
  assert.doesNotMatch(
    page,
    /href="\/project-materials\/(?:architecture\.md|changelog\.md|art-direction-references\.md|300-traces-source-package-2026-08-30\.zip|300-traces-archive-data-2026-08-30\.zip)"/,
  );
  assert.match(copy, /materialsTitle/);
  assert.doesNotMatch(page, /Annoymity00999/);
  const zip = "https://github.com/Anonymity00999/300-traces-template/archive/refs/heads/improvement/reader-review-20261227.zip";
  for (const file of ["README.md", "README.en.md", "docs/quick-start.md", "public/project-materials/README.md"]) {
    const text = await source(file);
    assert.ok(text.includes("(" + zip + ")"), file + " must download this revision's branch");
    const downloads = [...text.matchAll(/\(https:\/\/github\.com\/Anonymity00999\/300-traces-template\/archive\/refs\/heads\/[^)]+\.zip\)/g)];
    assert.ok(downloads.length >= 1 && downloads.every(match => match[0] === "(" + zip + ")"), file);
    assert.doesNotMatch(text, /archive\/refs\/heads\/main\.zip/);
  }
  assert.match(materialsReadme, /Verify third-party permissions and credits separately/);
  assert.match(materialsReadme, /Private records, original documents and film masters remain excluded/);
  assert.doesNotMatch(materialsReadme, /encrypted archive/);
  assert.match(architecture, /Public-safe architecture/);
  assert.match(changelog, /Public materials release/);
  assert.match(changelog, /removed the password requirement/);
  assert.match(references, /Studio Olafur Eliasson|Jenny Holzer|Rafael Lozano-Hemmer|Studio Drift/);
  assert.doesNotMatch(materialsReadme, /ARCHIVE_ADMIN_KEY\s*=/);
  assert.doesNotMatch(architecture, /ARCHIVE_ADMIN_KEY\s*=/);
  assert.doesNotMatch(changelog, /ARCHIVE_ADMIN_KEY\s*=/);
  assert.match(vercel, /X-Content-Type-Options/);
  assert.match(vercel, /Referrer-Policy/);
  assert.match(vercel, /Permissions-Policy/);
  assert.match(worker, /withSecurityHeaders/);
  assert.match(worker, /X-Content-Type-Options/);
});

test("the archive core is static before the first encounter", async () => {
  const index = await source("index.html");
  const mainlandIndex = await source("mainland.html");
  const page = (
    await Promise.all([source("app/trace-archive.tsx"), source("app/use-feedback.tsx"), source("app/feedback-keys.ts")])
  ).join("\n");
  const traces = await source("app/data/traces.ts");
  const bridge = await source("app/cloudbase-bridge.ts");
  const globalBuild = await source("vite.static.config.ts");
  const mainlandBuild = await source("vite.mainland.config.ts");

  assert.match(traces, /The reader carries the reviewed archive in the static build/);
  assert.doesNotMatch(page, /firstVisit|setFirstVisit|arrival-gate/);
  assert.match(page, /document\.documentElement\.lang/);
  assert.match(bridge, /VITE_USE_CLOUDBASE_BRIDGE/);
  assert.doesNotMatch(bridge, /anonymousAuthProvider\(\)\.signIn\(\)/);
  assert.doesNotMatch(index, /static\.cloudbase\.net|cloudbase-js-sdk/);
  assert.doesNotMatch(mainlandIndex, /static\.cloudbase\.net|cloudbase-js-sdk/);
  assert.match(page, /queueSubmission/);
  assert.match(page, /flushQueuedSubmissions/);
  assert.match(page, /IndexedDB unavailable/);
  assert.match(globalBuild, /releaseManifestPlugin\("global"\)/);
  assert.match(mainlandBuild, /releaseManifestPlugin\("mainland"\)/);
});

test("the runtime has one provider-neutral API boundary and non-blocking media states", async () => {
  const page = (
    await Promise.all([
      source("app/reader-catalog.ts"),
      source("app/period-section.tsx"),
      source("app/reader-header.tsx"),
      source("app/use-archive-data.ts"),
    ])
  ).join("\n");
  const service = await source("app/archive-service.ts");
  const mainland = await source("app/mainland.ts");
  const mainlandEntry = await source("mainland.html");
  const settings = await source("api/site-settings.ts");

  assert.match(page, /safeBilibiliVideoUrl/);
  assert.match(page, /onError/);
  assert.match(await source("app/film-player.tsx"), /bilibili-entrance/);
  assert.match(mainland, /safeZhihuVideoUrl/);
  assert.match(mainland, /media-source-card/);
  assert.match(mainland, /periodImageMarkup/);
  assert.match(mainland, /periodAudioMarkup/);
  assert.match(mainland, /periodEventMarkup/);
  assert.match(mainland, /event-submissions/);
  assert.match(mainland, /guestbook/);
  assert.match(mainland, /image-unavailable/);
  assert.match(mainland, /data-period-image-random/);
  assert.doesNotMatch(mainland, /firstVisit|ARRIVAL_KEY|begin-encounter|arrival-gate/);
  assert.match(mainland, /BUNDLED_ARCHIVE_TRACES/);
  assert.match(mainland, /import data0 from "\.\/data\/trace-data-0\.json"/);
  assert.match(mainland, /readStoredStringArray/);
  assert.doesNotMatch(mainland, /Promise\.all\(\[fetch\("\/archive-data\/trace-data-0/);
  assert.match(settings, /zhihuVideoUrl/);
  assert.match(settings, /bilibiliVideoUrl/);
  assert.match(page, /safeBilibiliVideoUrl/);
  assert.match(service, /VITE_ARCHIVE_API_BASE/);
  assert.doesNotMatch(service, /GLOBAL_API_BASE|globalApiPath|IS_MAINLAND_BUILD \? \[/);
  assert.match(page, /archiveRequest/);
  assert.match(page, /PUBLIC_ARCHIVE_URL/);
  assert.match(mainlandEntry, /src=\"\/src\/main\.tsx\"/);
  assert.match(mainlandEntry, /wechat-first|media-v1/);
});

test("the local instruction library and the menu share the same invitation", async () => {
  const page = await source("app/reader-header.tsx");
  const library = await source("app/instruction-library.tsx");
  const route = await source("app/instruction-library/page.tsx");
  const index = await source("instruction-library/index.html");

  assert.match(page, /href=\"\/instruction-library\"/);
  assert.match(library, /300-traces-instruction-library-v1/);
  assert.match(page, /t\.filmInvitation/);
  assert.match(library, /defaultPageCopy\("zh"\)\.filmInvitation/);
  assert.match(library, /defaultPageCopy\("en"\)\.filmInvitation/);
  assert.match(resolvePageCopy("zh").filmInvitation, /知乎活动帖的评论区 @ 一位与三月份有关的村友.*异地.同城.*共同观影.*同意邀请.*两位村友都将获得电影票一张/);
  assert.match(resolvePageCopy("en").filmInvitation, /sooon village.*March.*Tag them in the comments on the Zhihu event post.*watch a film.*same city or miles apart.*say yes.*each get a cinema ticket/);
  assert.doesNotMatch(library, /项目工作台|Project workspace|score/);
  assert.match(library, /localStorage/);
  assert.match(library, /添加指令/);
  assert.match(library, /Add an instruction/);
  assert.doesNotMatch(library, /投稿一条指令|Offer an instruction/);
  assert.match(route, /InstructionLibrary/);
  assert.match(index, /指令库/);
});

test("submissions are saved locally and carry a stable id through the API boundary", async () => {
  const page = await source("app/use-feedback.tsx");
  const queue = await source("app/submission-queue.ts");
  const archive = await source("api/_archive.ts");
  const references = await source("api/references.ts");
  const events = await source("api/event-submissions.ts");
  const guestbook = await source("api/guestbook.ts");
  const media = await source("api/media-submissions.ts");

  assert.match(queue, /indexedDB/);
  assert.match(queue, /retry_wait/);
  assert.match(queue, /failed_permanent/);
  assert.match(queue, /x-archive-submission-id/);
  assert.match(queue, /status === 409/);
  assert.match(page, /const form = event\.currentTarget/);
  assert.doesNotMatch(page, /event\.currentTarget\.reset\(\)/);
  assert.match(archive, /x-archive-submission-id/);
  assert.match(archive, /existingSubmission/);
  for (const api of [references, events, guestbook, media]) {
    assert.match(api, /submissionId/);
    assert.match(api, /previous\?\.recordKind/);
  }
});

test("feedback stays private and the public guestbook is retired", async () => {
  const page = await source("app/use-feedback.tsx");
  const references = await source("api/references.ts");
  const guestbook = await source("api/guestbook.ts");
  const feedback = await source("api/guestbook.ts");
  const mainland = await source("functions/archive-api/index.js");

  assert.match(page, /\/api\/guestbook/);
  assert.doesNotMatch(page, /recent-witnesses recent-received/);
  assert.match(references, /410/);
  assert.match(guestbook, /recordKind: "feedback"/);
  assert.match(feedback, /const pathname = `feedback\/\$\{id\}\.json`/);
  assert.match(feedback, /不会公开显示/);
  assert.match(mainland, /path === "\/feedback"/);
  assert.match(mainland, /guestbook: \[\]/);
});

test("participant media upload is retired while legacy storage remains compatible", async () => {
  const page = (
    await Promise.all([source("app/trace-archive.tsx"), source("app/secondary-section.tsx")])
  ).join("\n");
  const archive = await source("api/_archive.ts");
  const submit = await source("api/media-submissions.ts");
  const serve = await source("api/media-submission.ts");
  const admin = await source("api/admin.ts");
  const references = await source("api/references.ts");
  const mainlandConfig = await source("vite.mainland.config.ts");
  const mainlandEntry = await source("mainland.html");
  const workspace = await source("app/archive-workspace.tsx");

  assert.doesNotMatch(page, /留下声音或照片|Leave a sound or photograph/);
  assert.doesNotMatch(
    page,
    /media-choice-grid|media-file-preview|mediaPreviewUrl|onSubmit=\{submitMedia\}/,
  );
  assert.doesNotMatch(page, /data-content-section="recent-media"/);
  assert.equal(resolvePageCopy("zh").secondaryOpen, "打开友情链接");
  assert.match(archive, /media: Array/);
  assert.match(archive, /media-submission\?id=/);
  assert.match(submit, /status: "pending"/);
  assert.match(submit, /access: "private"/);
  assert.match(serve, /status !== "approved"/);
  assert.match(admin, /recordKind === "media"/);
  assert.match(admin, /input\.action !== "delete"/);
  assert.match(admin, /deleted: id/);
  assert.match(workspace, /deleteRecord/);
  assert.match(workspace, /danger-button/);
  assert.match(mainlandConfig, /input: \{ index:/);
  assert.match(mainlandEntry, /media-v1/);
  assert.match(references, /export async function fetchReferenceMetadata/);
  assert.match(workspace, /metadataNote/);
});

test("personal exports stay scoped to an anonymous reading pass", async () => {
  const reader = await source("app/reader-export.ts");
  const endpoint = await source("api/participant-export.ts");
  const archive = await source("api/_archive.ts");
  const references = await source("api/references.ts");
  const events = await source("api/event-submissions.ts");
  const guestbook = await source("api/guestbook.ts");
  const media = await source("api/media-submissions.ts");

  assert.match(endpoint, /participant-self-export/);
  assert.match(endpoint, /item\.participantKey === key/);
  assert.doesNotMatch(endpoint, /dataUrl/);
  assert.match(references, /participantKey/);
  assert.match(events, /participantKey/);
  assert.match(guestbook, /passDigest: feedbackOwner\(pass\)/);
  const privateRecord = guestbook.slice(guestbook.indexOf("const record: Feedback"), guestbook.indexOf("await contributionStore.create"));
  assert.doesNotMatch(privateRecord, /participantKey|receiptKey/);
  assert.match(media, /participantKey/);
  assert.doesNotMatch(archive, /participantKey.*PublicCommunityIndex/);
});

test("dated event submissions stay private until review", async () => {
  const submit = await source("api/event-submissions.ts");
  const archive = await source("api/_archive.ts");
  const community = await source("api/community.ts");
  const admin = await source("api/admin.ts");
  const mainland = await source("functions/archive-api/index.js");

  assert.match(submit, /recordKind: "event"/);
  assert.match(submit, /validDate/);
  assert.match(submit, /status: "pending"/);
  assert.match(archive, /events: Array/);
  assert.match(archive, /publicEvent/);
  assert.match(community, /events/);
  assert.match(admin, /recordKind === "event"/);
  assert.match(mainland, /\/event-submissions/);
  assert.match(mainland, /recordKind: "event"/);
  assert.match(mainland, /path === "\/guestbook"/);
  assert.match(mainland, /publicGuestbook/);
  assert.match(mainland, /participant-export/);
  assert.match(mainland, /participantKey/);
  assert.match(mainland, /x-archive-submission-id/);
});

test("the finished page no longer uses the starter loading screen", async () => {
  const page = await source("app/page.tsx");
  const layout = await source("app/layout.tsx");
  const packageJson = await source("package.json");

  assert.match(page, /TraceArchive/);
  assert.match(layout, /300条痕迹/);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
});

test("the shared viewing room stays separate from the artwork", async () => {
  const room = await source("app/watch-room.tsx");
  const roomIndex = await source("watch-room/index.html");
  const communityApi = await source("api/community.ts");
  const hosting = await source("vercel.json");

  assert.match(room, /聊天不收进《300条痕迹》/);
  assert.doesNotMatch(room, /短轮询|托管或转码|data\.error|error\.message/);
  assert.match(room, /videoUrl/);
  assert.match(room, /api\/watch-room/);
  assert.match(room, /刷新消息/);
  assert.match(room, /Refresh/);
  assert.match(communityApi, /WATCH_ROOM_MAX_AGE/);
  assert.match(communityApi, /WATCH_MAX_MESSAGES/);
  assert.match(hosting, /api\/watch-room/);
  assert.match(roomIndex, /同步观影/);
});

test("public reads are cached and quiet by default", async () => {
  const archive = await source("app/use-archive-data.ts");
  const mainland = await source("app/mainland.ts");
  const room = await source("app/watch-room.tsx");
  const community = await source("api/community.ts");
  const settings = await source("api/site-settings.ts");
  const atmosphere = await source("api/atmosphere.ts");
  const media = await source("api/media-submission.ts");

  assert.match(archive, /observePublicRefresh\(refreshCommunity,/);
  assert.match(mainland, /addEventListener\("online", refresh\)/);
  assert.doesNotMatch(archive + mainland, /setInterval\(/);
  assert.doesNotMatch(room, /setInterval|void pull\(/);
  assert.match(community, /s-maxage=120/);
  assert.match(settings, /s-maxage=300/);
  assert.match(atmosphere, /s-maxage=300/);
  assert.match(media, /useCache: true/);
});

test("community links use canonical URLs and encounter groups", async () => {
  const archive = (
    await Promise.all([source("app/secondary-section.tsx"), source("app/page-copy.ts")])
  ).join("\n");
  const snapshot = JSON.parse(await source("app/data/public-snapshot.json"));
  const links = snapshot.settings.relatedLinks;
  assert.equal(links.length, 12);
  assert.deepEqual(
    links.map((item) => item.url),
    [
      "https://www.notion.so/34d626d88ead8036b66bda38ad274ba6",
      "https://www.notion.so/189626d88ead8385b20c01a264b7fecf",
      "https://zhuanlan.zhihu.com/p/1971516956931780730",
      "https://zhuanlan.zhihu.com/p/2032092423548039573",
      "https://sooon.ai/",
      "https://zhuanlan.zhihu.com/p/620744835",
      "https://zhuanlan.zhihu.com/p/10053541075",
      "https://zhuanlan.zhihu.com/p/545472591",
      "https://www.zhihu.com/people/98-22-89-83-29",
      "https://apps.apple.com/cn/app/%E5%88%86%E6%89%8B%E6%96%AD%E8%81%94-28%E5%A4%A9%E8%87%AA%E6%84%88%E6%97%85%E7%A8%8B/id6763101191",
      "https://www.zhihu.com/collection/995741334",
      "https://apps.apple.com/cn/app/caritas-%E4%B8%80%E5%8F%B6%E5%BF%83%E8%88%9F/id6443437567",
    ],
  );
  assert.deepEqual(
    links.slice(0, 4).map((item) => item.kind),
    ["work", "work", "work", "work"],
  );
  assert.deepEqual(
    links.slice(0, 4).map((item) => item.activityId),
    ["moliere-viewing", "fruit-world", "moliere-viewing", "fruit-world"],
  );
  assert.deepEqual(
    links.slice(0, 4).map((item) => item.activityRole),
    ["activity", "activity", "related", "related"],
  );
  assert.equal(links[10].kind, "community");
  assert.equal(links[11].activityId, "yiyexinzhou");
  assert.ok(links.every((item) => item.enabled === true));
  assert.match(links[4].titleEn, /sooon\.ai/);
  assert.match(links[10].noteZh, /电台.*切换播放列表.*作品/);
  assert.deepEqual(
    links.slice(7, 9).map((item) => item.activityId),
    ["zhihu-curated-references", "zhihu-curated-references"],
  );
  assert.equal(links[9].activityId, "breakup-disconnection");

  // The public API and reader also receive older, independently saved settings.
  const [recommendation, app] = links.slice(8, 10);
  const legacy = {
    ...app, url: recommendation.url, activityId: "zhihu-nell-nell",
    titleZh: "知乎答主 nell nell 的 App ·《分手断连》",
    titleEn: "Zhihu answerer nell nell · App: Breakup Disconnection",
    noteZh: "当前以答主知乎主页作为入口；App 名称按你提供的资料标注。",
    noteEn: "The answerer’s Zhihu profile is the current entrance; the app title follows the supplied information.",
  };
  const expected = normalizeRelatedLinks([recommendation, app]);
  const repaired = normalizeRelatedLinks([recommendation, legacy]);
  assert.deepEqual(repaired, expected);
  assert.deepEqual(normalizeRelatedLinks(repaired), expected);
  const custom = { ...legacy, titleZh: "手动标题", noteEn: "Custom note", enabled: false };
  const [edited] = normalizeRelatedLinks([custom]);
  assert.equal(edited.url, app.url);
  assert.equal(edited.titleZh, custom.titleZh);
  assert.equal(edited.noteEn, custom.noteEn);
  assert.equal(edited.enabled, false);
  const updated = { ...expected[1], url: "https://example.org/new-app" };
  assert.deepEqual(normalizeRelatedLinks([updated]), [updated]);
  assert.match(archive, /以斯帖的晨祷/);
  assert.match(archive, /related-links-category/);
  assert.match(archive, /related-activity-actions/);
  assert.match(archive, /related-link-open/);
  assert.doesNotMatch(archive, /相遇母体|Encounter roots/);
});

test("reader, mirror and described film support listening without audio download actions", async () => {
  for (const file of ["app/period-sound.tsx", "app/mainland.ts", "app/media-accessibility.tsx"]) {
    const page = await source(file);
    assert.doesNotMatch(page, /sound-download|periodSoundDownload|downloadUrl|audio-download/);
    assert.match(page, /controlslist="nodownload"\s+preload="none"/i);
  }
  assert.doesNotMatch(await source("app/page-copy.ts"), /periodSoundDownload/);
});
