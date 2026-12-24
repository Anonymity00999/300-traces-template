import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { observeSize, scrollToBlock } from "./browser-support.ts";
import { createPortal } from "react-dom";
import { captionAt, captionTime, parseSubtitles } from "./caption-logic";
import { MEDIA_ALTERNATIVES, mediaTextAssets, type AudioCaptionSource } from "./data/media-alternatives";
import { useAccessibility } from "./accessibility";
import { FILM_DESCRIPTION_AUDIO } from "./data/film-description";
import { claimPlayback, useExclusivePlayback } from "./media-coordination";
import { visibleSourceLabel, transcriptReadingText } from "./media";
export { MEDIA_ALTERNATIVES } from "./data/media-alternatives";

// Cache successful, public source text in memory only. Failed requests can retry.
const resources = new Map<string, Promise<string>>();
function readText(url: string) {
  const existing = resources.get(url);
  if (existing) return existing;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const request = fetch(url, { signal: controller.signal }).then(async (response) => {
    if (!response.ok) throw new Error("Text unavailable");
    const value = await response.text();
    if (value.trim().length < 3 || value.length > 1000000 || /<!doctype|<html/i.test(value.slice(0, 300))) throw new Error("Invalid text asset");
    return value;
  }).catch((error: unknown) => { resources.delete(url); throw error; }).finally(() => clearTimeout(timeout));
  resources.set(url, request);
  return request;
}

function useMediaText(url: string | undefined, enabled: boolean, retry: number) {
  const [result, setResult] = useState({ url: "", text: "", failed: false });
  useEffect(() => {
    if (!enabled || !url) return;
    let live = true;
    setResult({ url, text: "", failed: false });
    void readText(url).then((text) => { if (live) setResult({ url, text, failed: false }); }).catch(() => { if (live) setResult({ url, text: "", failed: true }); });
    return () => { live = false; };
  }, [url, enabled, retry]);
  return result.url === url ? result : { text: "", failed: false };
}

function useAudioClock(playerRef: RefObject<HTMLAudioElement | null> | undefined) {
  const [time, setTime] = useState(0);
  useEffect(() => {
    const player = playerRef?.current;
    if (!player) return;
    const update = () => setTime(player.currentTime);
    update();
    for (const event of ["timeupdate", "seeking", "seeked", "emptied", "loadedmetadata", "ended"]) player.addEventListener(event, update);
    return () => { for (const event of ["timeupdate", "seeking", "seeked", "emptied", "loadedmetadata", "ended"]) player.removeEventListener(event, update); };
  }, [playerRef]);
  return time;
}

function EditionTitle({ title, zh, lang }: { title: string; zh: boolean; lang: "zh" | "en" }) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready");
  const original = useRef<HTMLElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(title);
      setState("copied");
    } catch {
      const selection = window.getSelection();
      if (original.current && selection) selection.selectAllChildren(original.current);
      setState("manual");
    }
  }
  return <div className="edition-title">
    <cite ref={original} lang={lang}>{title}</cite>
    <button type="button" onClick={copy}>{zh ? "复制原题" : "Copy original title"}</button>
    <span role="status">{state === "copied" ? (zh ? "已复制" : "Copied")
      : state === "manual" ? (zh ? "请手动复制原题" : "Copy the title manually") : ""}</span>
  </div>;
}

function RelatedTexts({ id, zh }: { id: string; zh: boolean }) {
  const alternative = MEDIA_ALTERNATIVES[id];
  return alternative.relatedText?.length ? <div className="media-related-text" role="group" aria-label={zh ? "相关文字" : "Related reading"}><h4>{zh ? "相关文字" : "Related reading"}</h4><ul>{alternative.relatedText.map(link => <li key={link.url}><a href={link.url} target="_blank" rel="noreferrer">{zh ? link.titleZh : link.titleEn} ↗</a></li>)}</ul></div> : null;
}

// A source-only entry has no playable recording or synced transcript. Its
// existing short bilingual summary is built in and opens only on request.
export function EpisodeSummary({ id, locale, titleId, title, lang, onRead }: {
  id: string; locale: "zh" | "en"; titleId: string; title?: string; lang: "zh" | "en"; onRead: () => void;
}) {
  const item = MEDIA_ALTERNATIVES[id];
  const { preferences } = useAccessibility();
  const [language, setLanguage] = useState(locale);
  useEffect(() => setLanguage(locale), [locale]);
  if (item?.kind !== "programme-summary") return null;
  const zh = locale === "zh";
  return (
    <details id={`media-text-${id}`}
      className={preferences.enabled ? "media-text-alternative edition-summary" : "edition-summary"}
      onToggle={event => { if (event.currentTarget.open) onRead(); }}>
      <summary aria-labelledby={`media-label-${id} ${titleId}`}>
        <span id={`media-label-${id}`}>{zh ? "读本期提要" : "Read episode summary"}</span>
      </summary>
      <div className="transcript-language" role="group" aria-label={zh ? "提要语言" : "Summary language"}>
        <button type="button" lang="zh" aria-pressed={language === "zh"} onClick={() => setLanguage("zh")}>中文</button>
        <button type="button" lang="en" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>English</button>
      </div>
      <div className="media-description-text" lang={language}>
        {(language === "zh" ? item.textZh : item.textEn).split("\n").map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </div>
      {title && <EditionTitle title={title} zh={zh} lang={lang} />}
      <RelatedTexts id={id} zh={language === "zh"} />
    </details>
  );
}

export function MediaTextAlternative({ id, locale, titleId, showSource = true, playerRef, active = false, onSeek, onRead, onAlternativePlay }: {
  id: string; locale: "zh" | "en"; titleId?: string; showSource?: boolean; playerRef?: RefObject<HTMLAudioElement | null>; active?: boolean; onSeek?: (seconds: number) => void; onRead?: () => void; onAlternativePlay?: () => void;
}) {
  const zh = locale === "zh", alternative = MEDIA_ALTERNATIVES[id];
  const { preferences } = useAccessibility();
  const [textLocale, setTextLocale] = useState(locale);
  useEffect(() => setTextLocale(locale), [locale]);
  const assets = mediaTextAssets(alternative, textLocale);
  const independentAudio = useRef<HTMLAudioElement>(null);
  useExclusivePlayback(`text-${id}`, () => independentAudio.current?.pause());
  const [open, setOpen] = useState(false), [timed, setTimed] = useState(false), [retry, setRetry] = useState(0);
  const recoveredText = useRef<HTMLDivElement>(null), retryFocus = useRef(false);
  const transcript = useMediaText(assets?.transcriptUrl, preferences.enabled && open, retry);
  const subtitles = useMediaText(assets?.subtitlesUrl, preferences.enabled && open && timed, retry);
  useEffect(() => { if (!preferences.enabled) { setOpen(false); setTimed(false); retryFocus.current = false; } }, [preferences.enabled]);
  useEffect(() => { const player = independentAudio.current; return () => { player?.pause(); }; }, [preferences.enabled, open]);
  const cues = useMemo(() => parseSubtitles(subtitles.text), [subtitles.text]);
  const time = useAudioClock(open && timed && active ? playerRef : undefined);
  const current = active ? captionAt(cues, time) : undefined;
  useEffect(() => {
    if (open && retryFocus.current && (timed ? cues.length : transcript.text)) {
      retryFocus.current = false; recoveredText.current?.focus({ preventScroll: true });
    }
  }, [open, timed, cues.length, transcript.text]);
  const retryText = () => { retryFocus.current = true; setRetry(value => value + 1); };
  const paragraphs = useMemo(() => {
    if (alternative?.localizedAssets) return transcriptReadingText(transcript.text).split(/\n\s*\n/).filter(line => line.trim());
    const lines = transcript.text.split(/\r?\n/).filter((line) => line.trim());
    const result: string[] = [];
    for (let i = 0; i < lines.length; i += 5) result.push(lines.slice(i, i + 5).join(" "));
    return result;
  }, [transcript.text, alternative]);
  const available = Boolean(assets?.transcriptUrl);
  // Never show an expandable control whose only content is "not ready".
  if (!preferences.enabled) return null;
  if (!alternative) return <span className="media-text-unavailable">{zh ? "文字稿暂缺" : "Transcript unavailable"}</span>;
  const label = id === "main-film" ? (zh ? "主片文字稿" : "Film transcript") : available ? (zh ? "阅读全文" : "Read transcript") : alternative.kind === "programme-summary" ? (zh ? "节目内容提要" : "Programme summary") : alternative.kind === "event-preview" ? (zh ? "活动预告提要" : "Event preview") : (zh ? "声音文字" : "Sound description");
  return <details id={`media-text-${id}`} className="media-text-alternative" onToggle={(event) => { const next = event.currentTarget.open; setOpen(next); if (next) onRead?.(); }}>
    <summary aria-labelledby={titleId ? `media-label-${id} ${titleId}` : undefined}><span id={`media-label-${id}`}>{label}</span></summary>
    <div className="media-description-text" lang={locale} hidden={available}>{(zh ? alternative.textZh : alternative.textEn).split("\n").map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
    {id === "main-film" && open && <div className="film-described-standalone" role="group" aria-label={zh ? "收听描述版" : "Listen with audio description"}><span>{zh ? "收听描述版" : "Listen with audio description"}</span><audio ref={independentAudio} controls controlsList="nodownload" preload="none" src={FILM_DESCRIPTION_AUDIO[locale]} aria-label={zh ? "主片音频描述 · 中文" : "Film with audio description in English"} onPlay={() => { claimPlayback(`text-${id}`); onAlternativePlay?.(); }} /></div>}
    {available && <>
      {alternative.localizedAssets?.zh && alternative.localizedAssets?.en && <div className="transcript-language" role="group" aria-label={zh ? "文字稿语言" : "Transcript language"}><button type="button" aria-pressed={textLocale === "zh"} onClick={() => setTextLocale("zh")}>{zh ? "中文" : "Chinese"}</button><button type="button" aria-pressed={textLocale === "en"} onClick={() => setTextLocale("en")}>English</button></div>}
      <div className="transcript-tools">{assets?.subtitlesUrl && onSeek && <button type="button" aria-pressed={timed} onClick={() => setTimed((value) => !value)}>{timed ? (zh ? "段落阅读" : "Read as paragraphs") : (zh ? "按时间定位" : "Browse timestamps")}</button>}<a href={assets?.transcriptUrl} download>{zh ? "下载文字稿" : "Download transcript"}</a>{assets?.subtitlesUrl && <a href={assets.subtitlesUrl} download>{zh ? "下载字幕" : "Download subtitles"}</a>}</div>
      {timed && onSeek ? cues.length ? <div ref={recoveredText} tabIndex={-1} className="transcript-cues" lang={assets?.language}>{cues.map((cue, index) => <button className="transcript-cue" type="button" key={`${cue.start}-${index}`} aria-current={current === cue ? "true" : undefined} onClick={() => onSeek(cue.start)}><span className="sr-only">{zh ? "播放 " : "Play from "}</span><time>{captionTime(cue.start)}</time><span>{cue.text}</span></button>)}</div> : <TextLoadState failed={subtitles.failed} zh={zh} onRetry={retryText} />
        : transcript.text ? <div ref={recoveredText} tabIndex={-1} className="transcript-body" lang={assets?.language}>{paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div> : <TextLoadState failed={transcript.failed} zh={zh} onRetry={retryText} />}
    </>}
    {showSource && (
      <>
        <p className="transcript-provenance">{visibleSourceLabel(alternative.sourceLabel)}</p>
        <a href={alternative.captionSourceUrl || alternative.sourceUrl} target="_blank" rel="noreferrer">
          {alternative.captionSourceUrl ? (zh ? "旁白来源" : "Narration source") : (zh ? "文字来源" : "Text source")} ↗
        </a>
      </>
    )}
    <RelatedTexts id={id} zh={zh} />
  </details>;
}

export function UnavailableAudioCaptions({ source, locale, onRead }: {
  source: AudioCaptionSource; locale: "zh" | "en"; onRead: () => void;
}) {
  const zh = locale === "zh";
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState(locale);
  const [retry, setRetry] = useState(0);
  useEffect(() => { setLang(locale); }, [locale]);
  const files = source.kind === "files" ? source : undefined;
  const captions = useMediaText(files?.[lang], open && !!files, retry);
  const groups = useMemo(() => {
    if (!open || !captions.text) return [];
    const cues = parseSubtitles(captions.text);
    const paragraphs: string[] = [];
    for (let i = 0; i < cues.length; i += 5)
      paragraphs.push(cues.slice(i, i + 5).map(cue => cue.text).join(lang === "zh" ? "" : " "));
    return paragraphs;
  }, [open, captions.text, lang]);
  if (!files) return null;
  return <details className="media-text-alternative audio-caption-fallback" onToggle={e => {
    const next = e.currentTarget.open;
    setOpen(next);
    if (next) onRead();
  }}>
    <summary>{zh ? "阅读字幕" : "Read captions"}</summary>
    {open && <>
      <div className="transcript-language" role="group" aria-label={zh ? "字幕语言" : "Caption language"}>
        <button type="button" aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>{zh ? "中文" : "Chinese"}</button>
        <button type="button" aria-pressed={lang === "en"} onClick={() => setLang("en")}>English</button>
      </div>
      {files.automatic && <span className="audio-caption-origin">{zh ? "自动字幕" : "Auto captions"}</span>}
      {groups.length ? <div className="transcript-body" lang={lang}>{groups.map((line, i) => <p key={i}>{line}</p>)}</div>
        : <TextLoadState failed={captions.failed || !!captions.text} zh={zh} onRetry={() => setRetry(n => n + 1)} />}
    </>}
  </details>;
}

function TextLoadState({ failed, zh, onRetry }: { failed: boolean; zh: boolean; onRetry: () => void }) {
  return <div><p role="status">{failed ? (zh ? "文字稿未能加载。" : "Couldn’t load the transcript.") : (zh ? "正在加载文字稿…" : "Loading transcript…")}</p>{failed && <button className="transcript-retry" type="button" onClick={onRetry}>{zh ? "重试" : "Retry"}</button>}</div>;
}

type CaptionLocale = "zh" | "en";
export type CaptionMode = "off" | "both" | CaptionLocale;

type CaptionMenuProps = {
  locale: CaptionLocale;
  mode: CaptionMode;
  setMode: (mode: CaptionMode) => void;
  choice?: (element: HTMLSelectElement | null) => void;
};

export function AudioCaptionMenu({ locale, mode, setMode, choice }: CaptionMenuProps) {
  const zh = locale === "zh";
  return (
    <label className="audio-caption-menu">
      <b aria-hidden="true">CC</b>
      <select
        ref={choice}
        className="audio-caption-select"
        value={mode}
        aria-label={zh ? "广播字幕" : "Audio captions"}
        onChange={event => setMode(event.currentTarget.value as CaptionMode)}
      >
        <option value="off">{zh ? "关闭字幕" : "Captions off"}</option>
        <option value="both">{zh ? "中英双语" : "English + 中文"}</option>
        <option value="zh">中文</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}

function useTimedTrack(url: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const loaded = useMediaText(url, Boolean(url), attempt);
  const cues = useMemo(() => parseSubtitles(loaded.text), [loaded.text]);
  const failed = loaded.failed || (!!loaded.text && !cues.length);
  function retry() {
    if (url && failed) {
      // The HTTP request may have succeeded with an invalid subtitle file.
      resources.delete(url);
      setAttempt(n => n + 1);
    }
  }
  return { cues, failed, retry, pending: !!url && !failed && !loaded.text };
}

// Observe the in-flow slot, never the fixed panel. Keep its last height so that
// scrolling past the player cannot move the page and immediately undo the switch.
function useCaptionPosition(following: boolean) {
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [reserved, setReserved] = useState(0);
  const floating = following && reserved > 0;
  useEffect(() => {
    const slot = anchor.current;
    if (!following || !slot) {
      setReserved(0);
      return;
    }
    const update = (height: number, visible: number, viewport: number) => {
      setReserved(visible < Math.min(height * .98, viewport * .5) ? height : 0);
    };
    if (typeof IntersectionObserver !== "function") {
      // Some embedded browsers omit observers. Read layout once per frame,
      // only while following a playing recording.
      let frame = 0;
      const measure = () => {
        frame = 0;
        const rect = slot.getBoundingClientRect();
        const viewport = window.innerHeight;
        update(rect.height, Math.max(0, Math.min(rect.bottom, viewport) - Math.max(rect.top, 0)), viewport);
      };
      const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
      measure();
      window.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", schedule);
      return () => {
        window.removeEventListener("scroll", schedule);
        window.removeEventListener("resize", schedule);
        cancelAnimationFrame(frame);
      };
    }
    const observer = new IntersectionObserver(([entry]) => {
      update(entry.boundingClientRect.height, entry.intersectionRect.height, entry.rootBounds?.height ?? window.innerHeight);
    }, { threshold: [0, .25, .5, .75, .98, 1] });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [following]);

  useLayoutEffect(() => {
    const box = panel.current;
    if (!floating || !box) return;
    const root = document.documentElement;
    const reserveSpace = () => {
      const height = box.offsetHeight;
      const bottom = parseFloat(getComputedStyle(box).bottom) || 0;
      root.style.setProperty("--caption-inset", height ? `${height + bottom + 12}px` : "0px");
    };
    reserveSpace();
    const stop = observeSize(box, reserveSpace);
    // Without ResizeObserver the shared fallback watches window resizes.
    // Cue changes may also resize a bilingual caption without a window event.
    const changes = typeof ResizeObserver !== "function" && typeof MutationObserver === "function"
      ? new MutationObserver(reserveSpace) : undefined;
    changes?.observe(box, { childList: true, characterData: true, subtree: true });
    return () => {
      stop();
      changes?.disconnect();
      root.style.removeProperty("--caption-inset");
    };
  }, [floating]);

  function returnToPlayer() {
    scrollToBlock(anchor.current, "center");
    anchor.current?.focus({ preventScroll: true });
  }
  return { anchor, panel, floating, reserved, returnToPlayer };
}

export function AudioCaptions({ source, locale, playerRef, mode, setMode, following }: CaptionMenuProps & {
  source: AudioCaptionSource;
  playerRef: RefObject<HTMLAudioElement | null>;
  following: boolean;
}) {
  const zh = locale === "zh";
  const enabled = mode !== "off";
  const { anchor, panel, floating, reserved, returnToPlayer } = useCaptionPosition(enabled && following);
  const files = enabled && source.kind === "files" ? source : undefined;
  const chinese = useTimedTrack(files?.zh);
  const english = useTimedTrack(files?.en);
  const time = useAudioClock(enabled ? playerRef : undefined);
  // Leave the single-word gloss readable after a two-second pronunciation ends.
  const inline = source.kind === "inline"
    ? (source.cues.length === 1 && time >= source.cues[0].end ? source.cues[0] : captionAt(source.cues, time))
    : undefined;
  const tracks = { zh: chinese, en: english };
  const lines = {
    zh: inline?.zh ?? captionAt(chinese.cues, time)?.text,
    en: inline?.en ?? captionAt(english.cues, time)?.text,
  };
  // A large-type reader may have scrolled within the previous cue.
  useLayoutEffect(() => {
    if (floating && panel.current) panel.current.scrollTop = 0;
  }, [floating, panel, mode, lines.zh, lines.en]);
  const languages: CaptionLocale[] = mode === "off" ? [] : mode === "both" ? (zh ? ["zh", "en"] : ["en", "zh"]) : [mode];
  const failed = languages.filter(lang => tracks[lang].failed);
  const label = zh ? "同步字幕" : "Synchronised captions";
  const choice = useRef<HTMLSelectElement>(null);
  // Moving in or out of the portal replaces the select. Keep keyboard focus
  // only when it was on this control, without scrolling the reader away.
  const restoreChoice = useRef(false);
  const attachChoice = useCallback((element: HTMLSelectElement | null) => {
    if (!element) restoreChoice.current = document.activeElement === choice.current;
    choice.current = element;
    if (element && restoreChoice.current) {
      restoreChoice.current = false;
      element.focus({ preventScroll: true });
    }
  }, []);
  const failure = failed.length === 2
    ? (zh ? "字幕未能加载。" : "Couldn’t load the captions.")
    : failed[0] === "zh"
      ? (zh ? "中文字幕未能加载。" : "Couldn’t load the Chinese captions.")
      : (zh ? "英文字幕未能加载。" : "Couldn’t load the English captions.");

  const captions = (
    <div ref={panel} className={enabled ? `audio-captions${floating ? " is-floating" : ""}` : "audio-caption-off"}
      role={enabled ? "region" : undefined} aria-label={enabled ? label : undefined}>
      <div className="audio-caption-bar">
        <AudioCaptionMenu locale={locale} mode={mode} setMode={setMode} choice={attachChoice} />
        {floating && (
          <button type="button" className="audio-caption-return" onClick={returnToPlayer}>
            <span aria-hidden="true">↩</span> {zh ? "回到节目" : "Back to player"}
          </button>
        )}
        {files?.automatic && !floating && (
          <span className="audio-caption-origin">{zh ? "自动字幕" : "Auto captions"}</span>
        )}
      </div>
      {languages.map(lang => {
        const track = tracks[lang];
        if (track.failed) return null;
        const line = lines[lang];
        return <span key={lang} lang={lang}>{line || (track.pending ? "…" : "")}</span>;
      })}
      {failed.length > 0 && (
        <div className="audio-caption-issue">
          <span role="status">{failure}</span>
          <button type="button" className="audio-caption-retry" onClick={() => {
            choice.current?.focus({ preventScroll: true });
            for (const lang of failed) tracks[lang].retry();
          }}>{zh ? "重试" : "Retry"}</button>
        </div>
      )}
    </div>
  );
  return (
    <div ref={anchor} className="audio-caption-anchor" tabIndex={-1}
      style={floating ? { height: reserved } : undefined}>
      {floating ? createPortal(captions, document.body) : captions}
    </div>
  );
}

export function AudioSummary({ id, locale }: { id: string; locale: CaptionLocale }) {
  const item = MEDIA_ALTERNATIVES[id];
  if (item?.kind !== "programme-summary") return null;
  const zh = locale === "zh";
  return (
    <details className="audio-summary">
      <summary>{zh ? "中英提要" : "Bilingual summary"}</summary>
      <p lang={locale}>{zh ? item.textZh : item.textEn}</p>
      <p lang={zh ? "en" : "zh"}>{zh ? item.textEn : item.textZh}</p>
    </details>
  );
}

export function FilmCaptions({ locale, seconds, enabled, described = false }: { locale: "zh" | "en"; seconds: number; enabled: boolean; described?: boolean }) {
  const assets = mediaTextAssets(MEDIA_ALTERNATIVES["main-film"], locale);
  const subtitles = useMediaText(described ? `/accessibility/film-description/main-film-described.${locale}.srt` : assets?.subtitlesUrl, enabled, 0);
  const cues = useMemo(() => parseSubtitles(subtitles.text), [subtitles.text]);
  const cue = captionAt(cues, seconds);
  if (!enabled) return null;
  return <div className="film-captions" role="region" aria-label={locale === "zh" ? "主片字幕" : "Film captions"}>
    <span className="audio-captions-label">{described ? (locale === "zh" ? "音频描述与旁白 · 中文" : "Audio description & narration · EN") : (locale === "zh" ? "旁白与环境声 · 中文" : "Narration & ambient sound · EN")}</span>
    <span lang={locale}>{cue?.text || (subtitles.failed ? (locale === "zh" ? "字幕未能加载，可打开主片文字稿。" : "Captions didn’t load. Open the film transcript.") : "…")}</span>
  </div>;
}
