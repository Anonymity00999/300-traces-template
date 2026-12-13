import "./globals.css";
import "./cloudbase-bridge";
import { apiPath } from "./api-base";
import snapshot from "./data/public-snapshot.json";
import { ARCHIVE_CONFIG } from "./data/archive-config";
import { PERIOD_IMAGES } from "./data/period-images";
import { PERIOD_AUDIO } from "./data/period-audio";
import { PERIOD_EVENTS } from "./data/period-events";
import data0 from "./data/trace-data-0.json";
import data1 from "./data/trace-data-1.json";
import data2 from "./data/trace-data-2.json";
import { TITLE_TRANSLATIONS } from "./data/title-translations";
import { safeVimeoUrl, safeZhihuVideoUrl, visibleSourceLabel } from "./media";
import { initialReaderLocale } from "./reader-labels";

/**
 * Legacy standalone renderer retained for migration reference. Production
 * mainland builds use the shared React reader from src/main.tsx; keep new
 * feature work in the shared reader and adapter instead of adding a second
 * mainland implementation here.
 */
type Kind = "idea" | "article" | "answer";
type Trace = { id: number; sourceId: string; schemaVersion?: number; type: Kind; title: string; titleEn?: string; excerpt: string; excerptEn?: string; sourceLabel: string; sourceUrl: string; author?: string; createdAt?: string; topics?: string[] };
type PublicReference = { id?: string; schemaVersion?: number; recordKind?: "witness"; url: string; publishedAt?: string; title: string; excerpt?: string; type?: Kind; titleEn?: string; excerptEn?: string };
type PublicGuestbook = { id: string; recordKind: "guestbook"; message: string; name?: string; createdAt: string };
type PublicEvent = { id: string; recordKind: "event"; date: string; url: string; sourceLabel?: string; title: string; excerpt?: string; createdAt: string };
type PublicCommunity = { traces: PublicReference[]; guestbook: PublicGuestbook[]; events: PublicEvent[] };
type Copy = Record<string, string | undefined>;
const PERIOD_DATES = ARCHIVE_CONFIG.period.dates;
const root = document.querySelector<HTMLDivElement>("#root")!;
const globalArchiveApi = (import.meta.env.VITE_ARCHIVE_GLOBAL_API_BASE || "/api").replace(/\/+$/, "");
const globalArchiveApiCandidates = [globalArchiveApi];
const labels = { zh: { idea: "想法", article: "文章", answer: "回答", draw: "遇见一条未读痕迹", read: "标记为读过", readDone: "已经读过", open: "打开原文", all: "全部", foot: "阅读是一种接住。", next: "下一次靠近", intro: "一份可被遇见的阅读档案", community: "实时新增", communityIntro: "已经接住的内容，会在这里出现。", guestbook: "留下几句话", guestbookIntro: "不必署名。被审核接住以后，它会和后来到来的人相遇。", guestbookMessage: "想留下的话", guestbookName: "名字（选填）", guestbookAnonymous: "匿名", guestbookSend: "留下这句话", guestbookSending: "正在留下…", guestbookSent: "这句话已经收到，正在等待被接住。", guestbookError: "暂时没有接住，请稍后再试。", guestbookEmpty: "还没有人把话留在这里。", periodTitle: "时间层 · 2026.03.16–22", periodHeading: "回到那一周", periodIntro: "", periodCount: "条痕迹", periodEmpty: "这一天还没有留下可显示的片段。", periodEventsTitle: "这一天，也发生了", periodEventsNote: "", periodEventEmpty: "这一天暂时没有被收进来的事件。", periodEventOpen: "打开来源", eventOffer: "投稿当天事件", eventOfferIntro: "留下日期与来源链接；其余可以空着。", eventLink: "来源链接", eventDate: "发生日期", eventTitle: "事件标题", eventExcerpt: "简短说明", eventReason: "为什么交来", eventSend: "交来这一天", eventSent: "已经收到，正在等待审核。", source: "新的参考", mediaTitle: "影像入口", mediaIntro: "", vimeoLabel: "Vimeo 影像", zhihuLabel: "知乎视频备用入口", mediaUnavailable: "影像此刻没有接住。", mediaFallback: "可以改从外部入口打开；如果仍不可达，文字档案仍然可以继续。", mediaOpen: "打开外部入口" }, en: { idea: "Idea", article: "Article", answer: "Answer", draw: "Meet an unread trace", read: "Mark as read", readDone: "Already read", open: "Open original", all: "All", foot: "Reading is a way of receiving.", next: "The next approach", intro: "An archive made to be encountered", community: "Newly received", communityIntro: "Received pieces appear here.", guestbook: "Leave a few words", guestbookIntro: "No name is needed. Once held in review, they may meet someone arriving later.", guestbookMessage: "What would you like to leave?", guestbookName: "Name (optional)", guestbookAnonymous: "Anonymous", guestbookSend: "Leave these words", guestbookSending: "Leaving them…", guestbookSent: "Your words have arrived and are waiting to be held.", guestbookError: "They could not be held just now. Please try again.", guestbookEmpty: "No words have been left here yet.", periodTitle: "Time layer · 16–22 March 2026", periodHeading: "Return to that week", periodIntro: "", periodCount: "traces", periodEmpty: "Nothing from this day is ready to show yet.", periodEventsTitle: "Also happening on this day", periodEventsNote: "", periodEventEmpty: "Nothing has been received into this day’s event layer yet.", periodEventOpen: "Open source", eventOffer: "Offer an event from this day", eventOfferIntro: "Leave the date and source link; the other fields can stay empty.", eventLink: "Source link", eventDate: "Date of event", eventTitle: "Event title", eventExcerpt: "Short note", eventReason: "Why offer it?", eventSend: "Offer this day", eventSent: "Received. It is waiting for review.", source: "A new reference", mediaTitle: "Moving-image entrance", mediaIntro: "", vimeoLabel: "Vimeo film", zhihuLabel: "Zhihu video fallback", mediaUnavailable: "The film could not be held just now.", mediaFallback: "Try the external entrance; if it remains unreachable, the text archive can continue.", mediaOpen: "Open external entrance" } } as const;
function readStored(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function writeStored(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* local memory remains the source of truth */ } }
function readStoredStringArray(key: string) { try { const value = JSON.parse(readStored(key) || "[]"); return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; } catch { return []; } }
let locale = initialReaderLocale(readStored("trace-archive-locale-v1"));
let filter: Kind | "all" = "all";
let periodDate: string = PERIOD_DATES[0];
let traces: Trace[] = [];
const BUNDLED_ARCHIVE_TRACES: Trace[] = [...data0, ...data1, ...data2].map((trace) => ({
  ...trace,
  type: trace.type === "idea" || trace.type === "answer" ? trace.type : "article",
  titleEn: TITLE_TRANSLATIONS[trace.title],
})) as Trace[];
let archiveTraces: Trace[] = BUNDLED_ARCHIVE_TRACES;
let publicTraces: PublicReference[] = Array.isArray(snapshot.traces) ? snapshot.traces as PublicReference[] : [];
let publicGuestbook: PublicGuestbook[] = [];
let publicEvents: PublicEvent[] = [];
let current = 0;
let read = new Set<string>(readStoredStringArray("trace-archive-read-v2"));
let periodImageIndex: Record<string, number> = {};

function savedCopy() { return ((snapshot.settings as { zh?: Copy; en?: Copy } | undefined)?.[locale] || {}) as Copy; }
function cleanCopy(value: Copy) {
  const text = { ...value };
  const includesAny = (input: string | undefined, ...parts: string[]) => Boolean(input && parts.some((part) => input.includes(part)));
  if (includesAny(text.submitIntro, "留下一条链接", "自动整理", "私密审核处", "private place", "private review", "organized automatically", "random encounter")) text.submitIntro = locale === "zh" ? "只需一个链接；其他信息可选。" : "Only the link is needed; the other details are optional.";
  if (includesAny(text.consent, "私密审核", "private review")) text.consent = locale === "zh" ? "我知道这条链接需要审核。" : "I understand this link needs review.";
  if (includesAny(text.sent, "私密审核", "private review")) text.sent = locale === "zh" ? "已经收到。" : "Received.";
  if (includesAny(text.periodIntro, "图片先让这一周", "Images let this week return first")) text.periodIntro = "";
  if (includesAny(text.periodImageNote, "图片按日期进入", "已经遇见的图片", "Images enter by date", "already encountered")) text.periodImageNote = locale === "zh" ? "按日期轮动。" : "A rotation by date.";
  if (includesAny(text.periodSoundContinue, "换日期时", "声音仍留在水面上", "When the date changes", "sound stays on the water", "sound remains on the water")) text.periodSoundContinue = locale === "zh" ? "声音留在水面上。" : "Sound stays on the water.";
  if (includesAny(text.mediaIntro, "影像只是另一条", "film is another way")) text.mediaIntro = "";
  return text;
}
function escapeHtml(value: unknown) { return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character] || character)); }
function dateText(value: string) { const [, month, day] = value.split("-"); return locale === "zh" ? `${Number(month)}月${Number(day)}日` : `Mar ${Number(day)}`; }
function typeText(kind: Kind, text: Copy) { return text[`label${kind[0].toUpperCase()}${kind.slice(1)}`] || text[kind] || labels[locale][kind]; }
function traceKey(trace: Trace) { return trace.sourceId || String(trace.id); }
function isRead(trace: Trace) { return read.has(traceKey(trace)) || read.has(String(trace.id)); }
function periodImageMarkup(date: string) {
  const entries = PERIOD_IMAGES.filter((image) => image.status === "approved" && image.date === date);
  if (!entries.length) return "";
  const selectedIndex = (periodImageIndex[date] || 0) % entries.length;
  const image = entries[selectedIndex];
  const title = locale === "zh" ? "图片轮动层" : "Images in rotation";
  const note = locale === "zh" ? "按日期轮动。" : "A rotation by date.";
  const open = locale === "zh" ? "穿梭" : "Traverse";
  const random = locale === "zh" ? "遇见另一张图片" : "Meet another image";
  const credit = locale === "zh" ? "来源 / 说明" : "Source / note";
  const caption = locale === "en" ? image.captionEn || image.caption : image.caption;
  const alt = locale === "en" ? image.altEn || image.alt || image.caption : image.alt || image.caption;
  const imageCredit = locale === "en" ? image.creditEn || image.credit || image.sourceLabelEn || image.sourceLabel : image.credit || image.sourceLabel;
  return `<div class="period-image-layer"><div class="section-heading"><div><p class="eyebrow">${title}</p><span class="period-image-note">${note}</span></div><span class="period-image-date">${dateText(date)}</span></div><figure class="period-image-card"><a href="${escapeHtml(image.sourceUrl)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(image.imageUrl)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.hidden=true;this.parentElement.classList.add('is-unavailable')" /><span class="image-unavailable" aria-hidden="true">${locale === "zh" ? "图片暂时没有接住；可打开来源" : "The image could not be held; open its source"}</span></a><figcaption><div><strong>${escapeHtml(caption)}</strong><small>${credit}: ${escapeHtml(imageCredit)}</small></div><a href="${escapeHtml(image.sourceUrl)}" target="_blank" rel="noreferrer">${open} ↗</a></figcaption></figure><div class="period-image-controls"><button class="draw-button" type="button" data-period-image-random="${date}">↻ ${random}</button><span>${selectedIndex + 1} / ${entries.length}</span></div></div>`;
}
function periodAudioMarkup(date: string) {
  const entries = PERIOD_AUDIO.filter((audio) => audio.status === "approved" && audio.date === date);
  const title = locale === "zh" ? "声音也在这里" : "Sound is here too";
  const note = "";
  const open = locale === "zh" ? "穿梭" : "Traverse";
  const play = locale === "zh" ? "播放声音" : "Play sound";
  const download = locale === "zh" ? "下载声音" : "Download audio";
  const licenseLabel = locale === "zh" ? "来源" : "Credits";
  const empty = locale === "zh" ? "这一天暂时没有收进来的声音来源。" : "No sound source has been received into this day yet.";
  return `<div class="period-sound-layer"><div class="section-heading"><div><p class="eyebrow">${title}</p><h2>${dateText(date)}</h2></div><span class="period-intro">${note}</span></div>${entries.length ? `<div class="period-sound-list">${entries.map((entry) => { const entryTitle = locale === "en" ? entry.titleEn : entry.titleZh; return `<article class="period-sound-card"><div><span class="period-fragment-meta">${escapeHtml(visibleSourceLabel(entry.sourceLabel))} · ${escapeHtml(entry.duration || "")}</span><h3>${escapeHtml(entryTitle)}</h3><p>${escapeHtml(locale === "en" ? entry.noteEn : entry.noteZh)}</p>${entry.playbackUrl ? `<audio class="period-sound-player" controls preload="none" src="${escapeHtml(entry.playbackUrl)}" aria-label="${escapeHtml(`${play}: ${entryTitle}`)}"></audio>` : ""}</div><div class="period-sound-actions"><a class="read-button" href="${escapeHtml(entry.sourceUrl)}" target="_blank" rel="noreferrer">${open} ↗</a>${entry.downloadUrl ? `<a class="sound-download" href="${escapeHtml(entry.downloadUrl)}" target="_blank" rel="noreferrer">${download} ↓</a>` : ""}${entry.licenseUrl && entry.license ? `<details class="media-credits"><summary aria-label="${escapeHtml(`${licenseLabel}: ${entryTitle}`)}">${licenseLabel}</summary><div><span>${escapeHtml(entry.creator || visibleSourceLabel(entry.sourceLabel))}</span><a href="${escapeHtml(entry.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(entryTitle)} ↗</a><a class="sound-license" href="${escapeHtml(entry.licenseUrl)}" target="_blank" rel="noreferrer">${escapeHtml(entry.license)}</a>${entry.adaptation ? `<span>${escapeHtml(locale === "zh" ? entry.adaptation.zh : entry.adaptation.en)}</span>` : ""}</div></details>` : ""}</div></article>`; }).join("")}</div>` : `<p class="period-empty">${empty}</p>`}</div>`;
}
function periodEventMarkup(date: string, text: Copy) {
  const entries = [
    ...PERIOD_EVENTS.filter((event) => event.status === "confirmed" && event.date === date).map((event) => ({ id: event.id, url: event.sourceUrl, sourceLabel: event.sourceLabel, title: locale === "en" ? event.titleEn : event.titleZh, excerpt: locale === "en" ? event.excerptEn : event.excerptZh })),
    ...publicEvents.filter((event) => event.date === date).map((event) => ({ id: event.id, url: event.url, sourceLabel: event.sourceLabel || (locale === "zh" ? "参与者投稿" : "Participant submission"), title: event.title, excerpt: event.excerpt || "" })),
  ];
  const title = text.periodEventsTitle || labels[locale].periodEventsTitle;
  const empty = text.periodEventEmpty || labels[locale].periodEventEmpty;
  const open = locale === "zh" ? "穿梭" : "Traverse";
  const cards = entries.map((event) => `<a class="period-event" href="${escapeHtml(event.url)}" target="_blank" rel="noreferrer"><span class="period-fragment-meta">${escapeHtml(event.sourceLabel)}</span><strong>${escapeHtml(event.title)}</strong>${event.excerpt ? `<span>${escapeHtml(event.excerpt)}</span>` : ""}<b>${escapeHtml(open)} ↗</b></a>`).join("");
  return `<div class="period-events" aria-labelledby="period-events-heading"><div class="period-article-heading"><div><p class="eyebrow" id="period-events-heading">${escapeHtml(title)}</p></div></div><button class="offer-button period-event-offer-toggle" type="button" data-event-toggle="true">${escapeHtml(text.eventOffer || labels[locale].eventOffer)} <span aria-hidden="true">↗</span></button><form class="reference-form period-event-form" data-event-form="true" hidden><label>${escapeHtml(text.eventDate || labels[locale].eventDate)} <span class="field-note">${locale === "zh" ? "（必填）" : "(required)"}</span><input required type="date" name="date" min="2026-03-16" max="2026-03-22" value="${date}" /></label><label>${escapeHtml(text.eventLink || labels[locale].eventLink)} <span class="field-note">${locale === "zh" ? "（必填）" : "(required)"}</span><input required type="url" name="url" placeholder="https://" /></label><label>${escapeHtml(text.eventTitle || labels[locale].eventTitle)} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><input name="title" maxLength="160" /></label><label>${escapeHtml(text.eventExcerpt || labels[locale].eventExcerpt)} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><textarea name="excerpt" maxLength="500" rows="3"></textarea></label><label>${escapeHtml(text.eventReason || labels[locale].eventReason)} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><textarea name="reason" maxLength="600" rows="3"></textarea></label><label class="honeypot" aria-hidden="true">Website<input name="website" tabIndex="-1" autoComplete="off" /></label><p class="consent-note">${escapeHtml(text.consent || (locale === "zh" ? "它会先进入私密审核，不会自动公开。" : "It will enter private review first and will not be published automatically."))}</p><button class="submit-button" type="submit">${escapeHtml(text.eventSend || labels[locale].eventSend)}</button><p class="notice" data-event-status="true" role="status"></p></form>${cards ? `<div class="period-event-list">${cards}</div>` : `<p class="period-empty">${escapeHtml(empty)}</p>`}</div>`;
}
function choose() { const matching = traces.filter((trace) => filter === "all" || trace.type === filter); const unread = matching.filter((trace) => !isRead(trace)); const pool = unread.length ? unread : matching; const alternatives = pool.filter((trace) => trace.id !== current); current = (alternatives.length ? alternatives : pool)[Math.floor(Math.random() * (alternatives.length || pool.length))]?.id || traces[0].id; render(); }
function rebuildTraces() { traces = [...archiveTraces, ...publicTraces.map((trace, index) => ({ id: archiveTraces.length + index + 1, sourceId: trace.id || trace.url, schemaVersion: trace.schemaVersion, type: trace.type || "article", title: trace.title, titleEn: trace.titleEn, excerpt: trace.excerpt || "", excerptEn: trace.excerptEn, sourceLabel: "新的参考", sourceUrl: trace.url, createdAt: trace.publishedAt, topics: ["2026.03.16–22"] }))]; }
function globalApiPaths(path: string) { const normalized = (path.startsWith("/") ? path : `/${path}`).replace(/^\/api(?=\/|$)/, "") || "/"; return globalArchiveApiCandidates.map((base) => `${base}${normalized}`); }
const PENDING_SUBMISSIONS_KEY = "300-traces-pending-submissions-v1";
type SubmissionPayload = Record<string, string>;
function pendingSubmissions(): SubmissionPayload[] { try { const saved = JSON.parse(localStorage.getItem(PENDING_SUBMISSIONS_KEY) || "[]"); return Array.isArray(saved) ? saved.filter((item) => item && typeof item.url === "string") : []; } catch { return []; } }
function savePendingSubmission(payload: SubmissionPayload) { try { localStorage.setItem(PENDING_SUBMISSIONS_KEY, JSON.stringify([...pendingSubmissions(), payload].slice(-5))); } catch { /* local retry is optional */ } }
async function flushPendingSubmissions() {
  const saved = pendingSubmissions();
  if (!saved.length) return;
  const remaining: SubmissionPayload[] = [];
  for (const payload of saved) {
    try {
      const response = await requestWithFallback("/api/references", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok && response.status !== 409) remaining.push(payload);
    } catch { remaining.push(payload); }
  }
  try { localStorage.setItem(PENDING_SUBMISSIONS_KEY, JSON.stringify(remaining)); } catch { /* local retry is optional */ }
}
const PENDING_GUESTBOOK_KEY = "300-traces-pending-guestbook-v1";
function pendingGuestbook(): SubmissionPayload[] { try { const saved = JSON.parse(localStorage.getItem(PENDING_GUESTBOOK_KEY) || "[]"); return Array.isArray(saved) ? saved.filter((item) => item && typeof item.message === "string") : []; } catch { return []; } }
function savePendingGuestbook(payload: SubmissionPayload) { try { localStorage.setItem(PENDING_GUESTBOOK_KEY, JSON.stringify([...pendingGuestbook(), payload].slice(-5))); } catch { /* local retry is optional */ } }
async function flushPendingGuestbook() {
  const saved = pendingGuestbook();
  if (!saved.length) return;
  const remaining: SubmissionPayload[] = [];
  for (const payload of saved) {
    try {
      const response = await requestWithFallback("/api/guestbook", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok) remaining.push(payload);
    } catch { remaining.push(payload); }
  }
  try { localStorage.setItem(PENDING_GUESTBOOK_KEY, JSON.stringify(remaining)); } catch { /* local retry is optional */ }
}
const PENDING_EVENTS_KEY = "300-traces-pending-events-v1";
function pendingEvents(): SubmissionPayload[] { try { const saved = JSON.parse(localStorage.getItem(PENDING_EVENTS_KEY) || "[]"); return Array.isArray(saved) ? saved.filter((item) => item && typeof item.url === "string" && typeof item.date === "string") : []; } catch { return []; } }
function savePendingEvent(payload: SubmissionPayload) { try { localStorage.setItem(PENDING_EVENTS_KEY, JSON.stringify([...pendingEvents(), payload].slice(-5))); } catch { /* local retry is optional */ } }
async function flushPendingEvents() {
  const saved = pendingEvents();
  if (!saved.length) return;
  const remaining: SubmissionPayload[] = [];
  for (const payload of saved) {
    try {
      const response = await requestWithFallback("/api/event-submissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (!response.ok && response.status !== 409) remaining.push(payload);
    } catch { remaining.push(payload); }
  }
  try { localStorage.setItem(PENDING_EVENTS_KEY, JSON.stringify(remaining)); } catch { /* local retry is optional */ }
}
async function requestWithFallback(path: string, init: RequestInit) {
  let lastResponse: Response | null = null;
  for (const endpoint of [...new Set([apiPath(path), ...globalApiPaths(path)])]) {
    try {
      const response = await fetch(endpoint, init);
      lastResponse = response;
      // A route that is not present on the lightweight regional function must
      // continue to the global entrance; validation errors should still return.
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 404)) return response;
    } catch { /* try the second entrance */ }
  }
  if (lastResponse) return lastResponse;
  throw new Error(locale === "zh" ? "两个入口此刻都没有接住，请稍后再试。" : "Neither entrance could hold it just now. Please try again later.");
}
async function readPublicCommunity(): Promise<PublicCommunity> {
  const results = await Promise.allSettled([...new Set([apiPath("/api/community"), ...globalApiPaths("/api/community")])].map((endpoint) => fetch(endpoint).then((response) => response.ok ? response.json() : undefined)));
  const merged = new Map<string, PublicReference>();
  const guestbook = new Map<string, PublicGuestbook>();
  const events = new Map<string, PublicEvent>();
  for (const result of results) if (result.status === "fulfilled" && Array.isArray(result.value?.traces)) for (const item of result.value.traces as PublicReference[]) if (item?.url) merged.set(item.url, item);
  for (const result of results) if (result.status === "fulfilled" && Array.isArray(result.value?.guestbook)) for (const item of result.value.guestbook as PublicGuestbook[]) if (item?.id && item?.message) guestbook.set(item.id, item);
  for (const result of results) if (result.status === "fulfilled" && Array.isArray(result.value?.events)) for (const item of result.value.events as PublicEvent[]) if (item?.id && item?.url && item?.date) events.set(item.id, item);
  return { traces: [...merged.values()], guestbook: [...guestbook.values()], events: [...events.values()] };
}

function render() {
  const traverseLabel = locale === "zh" ? "穿梭" : "Traverse";
  const text: Copy = { ...labels[locale], ...cleanCopy(savedCopy()) };
  const item = traces.find((trace) => trace.id === current) || traces[0];
  if (!item) return;
  const totalRead = traces.filter(isRead).length;
  const typeButtons = (["all", "idea", "article", "answer"] as const).map((kind) => `<button class="filter-button ${filter === kind ? "is-active" : ""}" data-filter="${kind}">${kind === "all" ? text.all : typeText(kind, text)}</button>`).join("");
  const archive = escapeHtml(text.archive || (locale === "zh" ? "300条痕迹" : "300 traces"));
  const defaultHeading = locale === "zh" ? "慢一点，<em>遇见</em>一条痕迹。" : "Slow down. <em>Meet</em> a trace.";
  const heading = text.headingLead || text.headingEmphasis || text.headingTail ? `${escapeHtml(text.headingLead || "")}<em>${escapeHtml(text.headingEmphasis || "")}</em>${escapeHtml(text.headingTail || "")}` : defaultHeading;
  const intro = escapeHtml(text.intro || (locale === "zh" ? `这里有 ${traces.length} 个被留下的片段。` : `There are ${traces.length} fragments left here.`));
  const itemTitle = escapeHtml(locale === "en" ? item.titleEn || item.title : item.title);
  const itemExcerpt = escapeHtml(locale === "en" ? item.excerptEn || item.excerpt : item.excerpt);
  const itemUrl = escapeHtml(item.sourceUrl);
  const periodEntries = PERIOD_DATES.map((date) => ({ date, traces: traces.filter((trace) => trace.createdAt?.slice(0, 10) === date) }));
  const selectedPeriod = periodEntries.find((entry) => entry.date === periodDate) || periodEntries[0];
  const periodFragments = selectedPeriod.traces.slice(0, 3).map((trace) => `<a class="period-fragment" href="${escapeHtml(trace.sourceUrl)}" target="_blank" rel="noreferrer"><strong>${escapeHtml(locale === "en" ? trace.titleEn || trace.title : trace.title)}</strong><span>${escapeHtml(locale === "en" ? trace.excerptEn || trace.excerpt : trace.excerpt)}</span><b>${escapeHtml(traverseLabel)} ↗</b></a>`).join("");
  const reviewed = publicTraces.slice(-6).reverse();
  const witnessCards = reviewed.map((witness) => `<a href="${escapeHtml(witness.url)}" target="_blank" rel="noreferrer"><span>${escapeHtml(witness.publishedAt || (locale === "zh" ? "近来" : "Recently"))} · ${typeText(witness.type || "article", text)}</span><strong>${escapeHtml(witness.title || witness.url)}</strong>${witness.excerpt ? `<small class="witness-excerpt">“${escapeHtml(witness.excerpt)}”</small>` : ""}</a>`).join("");
  const siteSettings = snapshot.settings as { vimeoUrl?: string; zhihuVideoUrl?: string } | undefined;
  const vimeoUrl = safeVimeoUrl(siteSettings?.vimeoUrl);
  const zhihuVideoUrl = safeZhihuVideoUrl(siteSettings?.zhihuVideoUrl);
  const mediaMarkup = vimeoUrl || zhihuVideoUrl ? `<section class="media-entrance" aria-labelledby="media-entrance-heading"><div class="section-heading"><div><p class="eyebrow">${escapeHtml(text.mediaTitle || labels[locale].mediaTitle)}</p><h2 id="media-entrance-heading">${escapeHtml(text.mediaTitle || labels[locale].mediaTitle)}</h2></div><span class="period-intro">${escapeHtml(text.mediaIntro || labels[locale].mediaIntro)}</span></div><div class="media-grid">${vimeoUrl ? `<a class="media-source-card" href="${escapeHtml(vimeoUrl)}" target="_blank" rel="noreferrer"><span>Vimeo</span><strong>${escapeHtml(text.vimeoLabel || labels[locale].vimeoLabel)}</strong><small>${escapeHtml(text.mediaUnavailable || labels[locale].mediaUnavailable)} ${escapeHtml(text.mediaFallback || labels[locale].mediaFallback)}</small><b>${escapeHtml(text.mediaOpen || labels[locale].mediaOpen)} ↗</b></a>` : ""}${zhihuVideoUrl ? `<a class="media-source-card" href="${escapeHtml(zhihuVideoUrl)}" target="_blank" rel="noreferrer"><span>知乎 · Zhihu</span><strong>${escapeHtml(text.zhihuLabel || labels[locale].zhihuLabel)}</strong><small>${escapeHtml(text.mediaFallback || labels[locale].mediaFallback)}</small><b>${escapeHtml(text.mediaOpen || labels[locale].mediaOpen)} ↗</b></a>` : ""}</div></section>` : "";
  root.innerHTML = `<main class="archive-shell is-ready"><header class="site-header"><a class="wordmark" href="#top"><span class="wordmark-mark">◌</span><span>${archive}</span></a><div class="header-tools"><button class="language-switch" id="language">${locale === "zh" ? "EN" : "中文"}</button></div></header><div class="archive-content" id="top"><section class="intro-block"><p class="eyebrow">${escapeHtml(text.eyebrow || text.intro)}</p><h1>${heading}</h1><p class="intro-copy">${intro}</p></section><section class="progress-section"><div class="section-heading"><div><p class="eyebrow">${escapeHtml(text.footprint || (locale === "zh" ? "你的阅读足迹" : "Your reading traces"))}</p><h2>${escapeHtml(text.met || (locale === "zh" ? "已经与你相遇" : "Already met"))}</h2></div><div class="progress-total"><strong>${totalRead}</strong><span> / ${traces.length}</span></div></div><div class="progress-track"><span style="width:${traces.length ? totalRead / traces.length * 100 : 0}%"></span></div></section><section class="period-section" aria-labelledby="period-heading"><div class="section-heading"><div><h2 id="period-heading">${escapeHtml(text.periodHeading || labels[locale].periodHeading)}</h2></div><span class="period-intro">${escapeHtml(text.periodIntro || labels[locale].periodIntro)}</span></div><div class="period-timeline" role="tablist" aria-label="${escapeHtml(text.periodTitle || labels[locale].periodTitle)}">${periodEntries.map((entry) => `<button class="${entry.date === selectedPeriod.date ? "is-active" : ""}" data-period="${entry.date}" type="button" role="tab" aria-selected="${entry.date === selectedPeriod.date}"><span class="period-timeline-date">${dateText(entry.date)}</span><small>${entry.traces.length}</small></button>`).join("")}</div><div class="period-memory">${selectedPeriod.traces.length ? `<p class="period-date">${dateText(selectedPeriod.date)} · ${selectedPeriod.traces.length} ${escapeHtml(text.periodCount || labels[locale].periodCount)}</p><div class="period-fragments">${periodFragments}</div>` : `<p class="period-empty">${escapeHtml(text.periodEmpty || labels[locale].periodEmpty)}</p>`}</div></section><section class="encounter-section"><div class="encounter-topline"><div><p class="eyebrow">${escapeHtml(text.next || labels[locale].next)}</p><h2>${filter === "all" ? escapeHtml(text.all || labels[locale].all) : escapeHtml(typeText(filter, text))}</h2></div></div><div class="filter-row">${typeButtons}</div><div class="trace-card"><div class="trace-card-header"><span class="trace-number">${String(item.id).padStart(3, "0")} / ${traces.length}</span><span class="trace-type trace-type-${item.type}">${escapeHtml(typeText(item.type, text))}</span></div><div class="trace-card-body"><p class="trace-source">${escapeHtml(item.sourceLabel === "新的参考" ? text.source || item.sourceLabel : item.sourceLabel)}${item.author ? ` · ${escapeHtml(item.author)}` : ""}</p><h3>${itemTitle}</h3><p class="trace-excerpt">“${itemExcerpt}”</p></div><div class="trace-card-actions"><a class="open-button" href="${itemUrl}" target="_blank" rel="noreferrer">${escapeHtml(traverseLabel)} ↗</a><button class="read-button ${read.has(String(item.id)) ? "is-read" : ""}" id="read">${read.has(String(item.id)) ? "✓ " + escapeHtml(text.readAlready || text.readDone || labels[locale].readDone) : "＋ " + escapeHtml(text.read || labels[locale].read)}</button></div></div><button class="draw-button" id="draw">↻ ${escapeHtml(text.draw || labels[locale].draw)}</button></section><section class="offer-section"><button class="offer-button" id="offer-toggle" type="button">${escapeHtml(text.offer || (locale === "zh" ? "提交一份见证" : "Offer a witness"))} <span aria-hidden="true">↗</span></button><form id="offer-form" class="reference-form" hidden><h2>${escapeHtml(text.submitTitle || (locale === "zh" ? "提交你的见证" : "Offer your witness"))}</h2><p>${escapeHtml(text.submitIntro || (locale === "zh" ? "它会先进入私密审核；审核通过后，才会被后来的人遇见。" : "It waits in private review first; only then may it be encountered by someone arriving later."))}</p><label>${escapeHtml(text.link || (locale === "zh" ? "参考链接" : "Reference link"))} <span class="field-note">${locale === "zh" ? "（必填）" : "(required)"}</span><input required type="url" name="url" placeholder="https://" /></label><label>${escapeHtml(text.date || (locale === "zh" ? "发布日期" : "Publication date"))} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><input type="date" name="publishedAt" min="2026-03-16" max="2026-03-22" /></label><label>${escapeHtml(text.title || (locale === "zh" ? "标题" : "Title"))} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><input name="title" maxLength="160" /></label><label>${escapeHtml(text.excerpt || (locale === "zh" ? "短摘录" : "Short excerpt"))} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><textarea name="excerpt" maxLength="500" rows="3"></textarea></label><label>${escapeHtml(text.reason || (locale === "zh" ? "添加理由" : "Why offer it here?"))} <span class="field-note">${locale === "zh" ? "（选填）" : "(optional)"}</span><textarea name="reason" maxLength="600" rows="3"></textarea></label><label class="honeypot" aria-hidden="true">Website<input name="website" tabIndex="-1" autoComplete="off" /></label><button class="submit-button" id="offer-submit" type="submit">${escapeHtml(text.send || (locale === "zh" ? "把它交来" : "Offer it"))}</button><p class="notice" id="offer-status" role="status"></p></form></section>${reviewed.length ? `<section class="recent-witnesses" aria-labelledby="recent-witnesses-heading"><p class="eyebrow">${escapeHtml(text.community || labels[locale].community)}</p><h2 id="recent-witnesses-heading">${escapeHtml(text.communityIntro || labels[locale].communityIntro)}</h2><div>${witnessCards}</div></section>` : ""}<footer class="archive-footer"><span>${escapeHtml(text.footerRight || text.footer || labels[locale].foot)}</span></footer></div></main>`;
  const introBlock = document.querySelector<HTMLElement>(".intro-block");
  const periodMemory = document.querySelector<HTMLElement>(".period-memory");
  if (periodMemory) periodMemory.insertAdjacentHTML("beforebegin", `${periodImageMarkup(selectedPeriod.date)}${periodAudioMarkup(selectedPeriod.date)}${periodEventMarkup(selectedPeriod.date, text)}`);
  if (introBlock && mediaMarkup && !introBlock.querySelector(".media-entrance")) introBlock.insertAdjacentHTML("afterbegin", mediaMarkup);
  const readButton = document.querySelector<HTMLButtonElement>("#read");
  if (readButton) {
    readButton.classList.toggle("is-read", isRead(item));
    readButton.textContent = `${isRead(item) ? "✓ " + (text.readAlready || text.readDone || labels[locale].readDone) : "＋ " + (text.read || labels[locale].read)}`;
  }
  const offerFormElement = document.querySelector<HTMLFormElement>("#offer-form");
  const offerSubmitElement = document.querySelector<HTMLButtonElement>("#offer-submit");
  if (offerFormElement && offerSubmitElement && !offerFormElement.querySelector(".consent-note")) {
    const note = document.createElement("p");
    note.className = "consent-note";
    note.textContent = text.consent || (locale === "zh" ? "我知道这条链接需要审核。" : "I understand this link needs review.");
    offerFormElement.insertBefore(note, offerSubmitElement);
  }
  document.querySelector("#language")?.addEventListener("click", () => { locale = locale === "zh" ? "en" : "zh"; writeStored("trace-archive-locale-v1", locale); render(); });
  document.querySelector("#draw")?.addEventListener("click", choose);
  const offerToggle = document.querySelector<HTMLButtonElement>("#offer-toggle");
  const offerForm = document.querySelector<HTMLFormElement>("#offer-form");
  const offerStatus = document.querySelector<HTMLElement>("#offer-status");
  const offerSubmit = document.querySelector<HTMLButtonElement>("#offer-submit");
  offerToggle?.addEventListener("click", () => { if (!offerForm) return; offerForm.hidden = !offerForm.hidden; offerToggle.firstChild!.textContent = `${offerForm.hidden ? text.offer || (locale === "zh" ? "提交一份见证" : "Offer a witness") : text.close || (locale === "zh" ? "暂时收起" : "Close for now")} `; });
  offerForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!offerStatus || !offerSubmit) return;
    offerSubmit.disabled = true;
    offerStatus.textContent = text.sending || (locale === "zh" ? "正在放下…" : "Placing it…");
    let response: Response | null = null;
    try {
      const payload = Object.fromEntries(new FormData(offerForm)) as SubmissionPayload;
      response = await requestWithFallback("/api/references", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (locale === "zh" ? "暂时没有接住，请稍后再试。" : "It could not be held just now."));
      offerForm.reset();
      offerStatus.textContent = result.message || text.sent || (locale === "zh" ? "已经收到，它正在等待被接住。" : "Received. It is waiting to be held.");
    } catch (error) {
      const message = error instanceof Error ? error.message : (text.error || "Unable to submit.");
      if (!response || response.status >= 500 || message.includes("两个入口") || message.includes("Neither entrance")) {
        savePendingSubmission(Object.fromEntries(new FormData(offerForm)) as SubmissionPayload);
        offerStatus.textContent = locale === "zh" ? "入口暂时没有接住；这份参考已留在本机，稍后会继续交来。" : "The entrances are quiet for now; this reference is kept on this device and will be offered again later.";
      } else offerStatus.textContent = message;
    }
    finally { offerSubmit.disabled = false; }
  });
  const eventToggle = document.querySelector<HTMLButtonElement>("[data-event-toggle]");
  const eventForm = document.querySelector<HTMLFormElement>("[data-event-form]");
  const eventStatus = document.querySelector<HTMLElement>("[data-event-status]");
  const eventSubmit = eventForm?.querySelector<HTMLButtonElement>("button[type='submit']");
  eventToggle?.addEventListener("click", () => { if (!eventForm) return; eventForm.hidden = !eventForm.hidden; eventToggle.firstChild!.textContent = `${eventForm.hidden ? text.eventOffer || labels[locale].eventOffer : text.close || (locale === "zh" ? "暂时收起" : "Close for now")} `; });
  eventForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!eventStatus || !eventSubmit) return;
    eventSubmit.disabled = true;
    eventStatus.textContent = text.sending || (locale === "zh" ? "正在放下…" : "Placing it…");
    let response: Response | null = null;
    const payload = Object.fromEntries(new FormData(eventForm)) as unknown as SubmissionPayload;
    try {
      response = await requestWithFallback("/api/event-submissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (locale === "zh" ? "暂时没有接住，请稍后再试。" : "It could not be held just now."));
      eventForm.reset();
      eventStatus.textContent = result.message || text.eventSent || labels[locale].eventSent;
    } catch (error) {
      const message = error instanceof Error ? error.message : (text.error || "Unable to submit.");
      if (!response || response.status >= 500 || message.includes("两个入口") || message.includes("Neither entrance")) {
        savePendingEvent(payload);
        eventStatus.textContent = locale === "zh" ? "入口暂时没有接住；这条事件已留在本机，稍后会继续交来。" : "The entrances are quiet for now; this event is kept on this device and will be offered again later.";
      } else eventStatus.textContent = message;
    } finally { eventSubmit.disabled = false; }
  });
  const guestbookCards = publicGuestbook.slice(-8).reverse().map((entry) => `<article><span>${escapeHtml(entry.name || labels[locale].guestbookAnonymous)}</span><p>${escapeHtml(entry.message)}</p></article>`).join("");
  document.querySelector(".offer-section")?.insertAdjacentHTML("afterend", `<section class="guestbook-section"><p class="eyebrow">${escapeHtml(text.guestbook || labels[locale].guestbook)}</p><h2>${escapeHtml(text.guestbookIntro || labels[locale].guestbookIntro)}</h2><button class="offer-button" id="guestbook-toggle" type="button">${escapeHtml(text.guestbookSend || labels[locale].guestbookSend)} <span aria-hidden="true">↗</span></button><form id="guestbook-form" class="reference-form" hidden><label>${escapeHtml(text.guestbookMessage || labels[locale].guestbookMessage)} <span class="field-note">${locale === "zh" ? "（必填）" : "(required)"}</span><textarea required name="message" maxLength="500" rows="4"></textarea></label><label>${escapeHtml(text.guestbookName || labels[locale].guestbookName)} <input name="name" maxLength="60" /></label><label class="honeypot" aria-hidden="true">Website<input name="website" tabIndex="-1" autoComplete="off" /></label><button class="submit-button" id="guestbook-submit" type="submit">${escapeHtml(text.guestbookSend || labels[locale].guestbookSend)}</button><p class="notice" id="guestbook-status" role="status"></p></form>${guestbookCards ? `<div class="guestbook-entries">${guestbookCards}</div>` : `<p class="guestbook-empty">${escapeHtml(text.guestbookEmpty || labels[locale].guestbookEmpty)}</p>`}</section>`);
  const guestbookToggle = document.querySelector<HTMLButtonElement>("#guestbook-toggle");
  const guestbookForm = document.querySelector<HTMLFormElement>("#guestbook-form");
  const guestbookStatus = document.querySelector<HTMLElement>("#guestbook-status");
  const guestbookSubmit = document.querySelector<HTMLButtonElement>("#guestbook-submit");
  guestbookToggle?.addEventListener("click", () => { if (!guestbookForm) return; guestbookForm.hidden = !guestbookForm.hidden; guestbookToggle.firstChild!.textContent = `${guestbookForm.hidden ? text.guestbookSend || labels[locale].guestbookSend : text.close || (locale === "zh" ? "暂时收起" : "Close for now")} `; });
  guestbookForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!guestbookStatus || !guestbookSubmit) return;
    guestbookSubmit.disabled = true;
    guestbookStatus.textContent = text.guestbookSending || labels[locale].guestbookSending;
    let response: Response | null = null;
    const payload = Object.fromEntries(new FormData(guestbookForm)) as unknown as SubmissionPayload;
    try {
      response = await requestWithFallback("/api/guestbook", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || labels[locale].guestbookError);
      guestbookForm.reset();
      guestbookStatus.textContent = result.message || text.guestbookSent || labels[locale].guestbookSent;
    } catch (error) {
      const message = error instanceof Error ? error.message : labels[locale].guestbookError;
      if (!response || response.status >= 500 || message.includes("两个入口") || message.includes("Neither entrance")) {
        savePendingGuestbook(payload);
        guestbookStatus.textContent = locale === "zh" ? "入口暂时没有接住；这句话已留在本机，稍后会继续交来。" : "The entrances are quiet for now; these words are kept on this device and will be offered again later.";
      } else guestbookStatus.textContent = message;
    } finally { guestbookSubmit.disabled = false; }
  });
  document.querySelector("#read")?.addEventListener("click", () => { read.add(traceKey(item)); writeStored("trace-archive-read-v2", JSON.stringify([...read])); render(); });
  document.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((button) => button.addEventListener("click", () => { filter = button.dataset.filter as Kind | "all"; choose(); }));
  document.querySelectorAll<HTMLButtonElement>("[data-period]").forEach((button) => button.addEventListener("click", () => { periodDate = button.dataset.period || PERIOD_DATES[0]; render(); }));
  document.querySelectorAll<HTMLButtonElement>("[data-period-image-random]").forEach((button) => button.addEventListener("click", () => { const date = button.dataset.periodImageRandom || PERIOD_DATES[0]; const count = PERIOD_IMAGES.filter((image) => image.status === "approved" && image.date === date).length; periodImageIndex[date] = ((periodImageIndex[date] || 0) + 1) % Math.max(1, count); render(); }));
}

archiveTraces = BUNDLED_ARCHIVE_TRACES;
rebuildTraces();
current = traces[Math.floor(Math.random() * traces.length)]?.id || 0;
render();
void flushPendingSubmissions();
void flushPendingGuestbook();
void flushPendingEvents();

// Community data is optional. It refreshes after the reader is already usable,
// so a regional API outage cannot turn the public archive into a blank page.
const refresh = () => {
  if (document.visibilityState === "hidden") return;
  void readPublicCommunity().then(({ traces: reviewedTraces, guestbook, events }) => {
    if (reviewedTraces.length) publicTraces = [...new Map(reviewedTraces.map((trace) => [trace.url, trace])).values()];
    publicGuestbook = [...new Map(guestbook.map((entry) => [entry.id, entry])).values()];
    publicEvents = [...new Map(events.map((entry) => [entry.id, entry])).values()];
    rebuildTraces();
    render();
  }).catch(() => undefined);
};
window.setTimeout(refresh, 1200);
// The regional reader stays usable without turning the two API paths into a
// permanent heartbeat. Approved material can appear within a few minutes.
window.setInterval(refresh, 120000);
