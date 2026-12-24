import { useCallback, useEffect, useRef, useState } from "react";
import { coversRecording } from "./media-end";
import { observeVisibility } from "./browser-support.ts";
import { coverSources } from "./reader-images";
import { recordActivity } from "./reader-activity";
import { useAccessibility, useModalDialog } from "./accessibility";
import { FilmCaptions, MediaTextAlternative } from "./media-accessibility";
import { captionTime } from "./caption-logic";
import { bilibiliEmbedUrl, type filmForLocale, vimeoEmbedUrl } from "./media";
import { VERIFIED_BILIBILI_PART } from "./data/film-entrance";
import { FILM_DESCRIPTION_AUDIO, MAIN_FILM_SECONDS } from "./data/film-description";
import { descriptionSync, FILM_ORIGIN, filmTime } from "./film-logic";
import { claimPlayback, useExclusivePlayback } from "./media-coordination";

// The two crops share one frame. A missing rendition retries the original
// of the same crop. A network failure must never hide the playback controls.
function OceanCover() {
  const [fallback, setFallback] = useState(false);
  const [mobile, wide] = coverSources;
  return (
    <picture className="ocean-cover" aria-hidden="true">
      <source media={mobile.media} sizes={mobile.sizes} srcSet={fallback ? mobile.original : mobile.srcSet} />
      <img
        alt=""
        sizes={wide.sizes}
        srcSet={fallback ? undefined : wide.srcSet}
        src={wide.original}
        fetchPriority="high"
        onError={fallback ? undefined : () => setFallback(true)}
      />
    </picture>
  );
}

type Props = {
  text: Record<string, string>;
  locale: "zh" | "en";
  film: ReturnType<typeof filmForLocale>;
  switchTarget?: string;
  loadOnSwitch?: boolean;
  onSwitch: (load: boolean) => void;
  onInitialFallback?: () => void;
  cinemaMode: boolean;
  onCinemaModeChange: (value: boolean) => void;
  onMarkRead: () => void;
  onFinished: () => void;
  finished: boolean;
};

export function MediaEntrance({
  text, locale, film, switchTarget, loadOnSwitch, onSwitch, onInitialFallback, cinemaMode, onCinemaModeChange, onMarkRead, onFinished, finished,
}: Props) {
  const zh = locale === "zh";
  const { preferences, update } = useAccessibility();
  useEffect(() => () => onCinemaModeChange(false), [onCinemaModeChange]);
  const { route, platform, sourceUrl } = film;
  // Each switch mounts a fresh player. Selecting a platform on the cover never starts a request.
  const switchButton = useRef<HTMLButtonElement>(null);
  const startVimeo = route === "vimeo" && loadOnSwitch === true;
  const [frameState, setFrameState] = useState<"idle" | "loading" | "ready" | "failed">(
    loadOnSwitch ? "loading" : "idle",
  );
  useEffect(() => {
    if (loadOnSwitch !== undefined) switchButton.current?.focus({ preventScroll: true });
  }, [loadOnSwitch]);
  const [reloadToken, setReloadToken] = useState(0);
  const [seconds, setSeconds] = useState(0), [playing, setPlaying] = useState(false), [buffering, setBuffering] = useState(false), [rate, setRate] = useState(1);
  const [expanded, setExpanded] = useState(false), [masterMuted, setMasterMuted] = useState(false), [sourceMuted, setSourceMuted] = useState(false);
  const [described, setDescribed] = useState(false), [audioReady, setAudioReady] = useState(false), [audioFailed, setAudioFailed] = useState(false);
  const [playPending, setPlayPending] = useState(startVimeo);
  const iframe = useRef<HTMLIFrameElement>(null), stage = useRef<HTMLDivElement>(null), viewport = useRef<HTMLDivElement>(null), status = useRef<HTMLDivElement>(null), audio = useRef<HTMLAudioElement>(null);
  const fullscreenTrigger = useRef<HTMLButtonElement>(null);
  const pendingPlay = useRef(startVimeo);
  const initializedPlayer = useRef<MessageEventSource | null>(null);
  const hasReady = useRef(false);
  useEffect(() => { if (frameState === "ready") hasReady.current = true; }, [frameState]);
  const previousMode = useRef(preferences.enabled);
  const pendingSeek = useRef<number | null>(null), resumeDescription = useRef(false), audioPlayPending = useRef(false), nativeFullscreen = useRef(false);
  const frameVisible = useRef(true), pointerWithinFrame = useRef(false);
  const mouseBoundary = useRef(typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches);
  const pendingEnd = useRef<number | null>(null);
  const playbackStarted = useRef(false);
  const runtime = useRef({ described, audioReady, playing, buffering, seconds, masterMuted, onMarkRead, onFinished, onCinemaModeChange });
  runtime.current = { described, audioReady, playing, buffering, seconds, masterMuted, onMarkRead, onFinished, onCinemaModeChange };
  const embed = route === "vimeo" ? vimeoEmbedUrl(sourceUrl) : bilibiliEmbedUrl(sourceUrl, VERIFIED_BILIBILI_PART);
  const post = useCallback((method: string, value?: unknown) => { iframe.current?.contentWindow?.postMessage(JSON.stringify(value === undefined ? { method } : { method, value }), FILM_ORIGIN); }, []);
  const syncFramePointer = useCallback(() => {
    if (iframe.current) iframe.current.style.pointerEvents = !expanded && !described && frameVisible.current && (!mouseBoundary.current || pointerWithinFrame.current) ? "auto" : "none";
  }, [expanded, described]);
  const closeViewer = useCallback(() => {
    if (document.fullscreenElement === viewport.current) void document.exitFullscreen().catch(() => {});
    nativeFullscreen.current = false; setExpanded(false);
  }, []);
  useModalDialog(viewport, expanded, closeViewer);
  useEffect(() => {
    if (expanded) return;
    const changed = viewport.current?.dataset.wasExpanded;
    if (changed) { delete viewport.current!.dataset.wasExpanded; requestAnimationFrame(() => fullscreenTrigger.current?.focus({ preventScroll: true })); }
  }, [expanded]);
  useEffect(() => {
    const changed = () => { if (nativeFullscreen.current && !document.fullscreenElement) { nativeFullscreen.current = false; setExpanded(false); } };
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const openViewer = () => {
    if (viewport.current) viewport.current.dataset.wasExpanded = "true";
    setExpanded(true);
    // Keep one viewport-sized dialog in the document. Native fullscreen can
    // move Safari into another macOS Space and detach VoiceOver from controls.
    // The same focus trap, captions and Exit button now work on every browser.
  };
  useEffect(() => { syncFramePointer(); }, [syncFramePointer, frameState]);
  useEffect(() => {
    if (!stage.current) return;
    return observeVisibility(stage.current, visible => {
      frameVisible.current = visible;
      syncFramePointer();
    });
  }, [syncFramePointer]);
  const failDescription = useCallback(() => {
    if (!runtime.current.described) return;
    audio.current?.pause(); resumeDescription.current = false;
    audio.current?.removeAttribute("src");
    pendingPlay.current = false;
    setPlaying(false); setPlayPending(false); setAudioFailed(true); setAudioReady(false);
    post("pause"); runtime.current.onCinemaModeChange(false);
  }, [post]);
  const playDescription = useCallback(() => {
    const player = audio.current;
    if (!player || !runtime.current.described || audioPlayPending.current || !player.paused) return;
    audioPlayPending.current = true;
    void player.play().then(() => { if (!runtime.current.described) player.pause(); }).catch(error => {
      if (runtime.current.described && error?.name !== "AbortError") failDescription();
    }).finally(() => { audioPlayPending.current = false; });
  }, [failDescription]);
  const pauseFilm = useCallback(() => {
    // Bilibili has no documented pause command. Unmount it when another sound starts.
    if (route === "bilibili") {
      setFrameState((state) => state === "failed" ? state : "idle");
      return;
    }
    pendingPlay.current = false; resumeDescription.current = false;
    audio.current?.pause(); post("pause");
    setPlaying(false); setPlayPending(false); runtime.current.onCinemaModeChange(false);
  }, [post, route]);
  useExclusivePlayback("main-film", pauseFilm);
  useEffect(() => {
    const leaving = previousMode.current && !preferences.enabled;
    previousMode.current = preferences.enabled;
    if (leaving && described) { pauseFilm(); setDescribed(false); setAudioFailed(false); post("setMuted", masterMuted); }
  }, [preferences.enabled, described, masterMuted, pauseFilm, post]);
  useEffect(() => {
    // Only Vimeo provides a ready handshake. Bilibili may already be playing
    // while subresources delay the frame's load event. Never time it out here.
    if (route !== "vimeo" || !embed || frameState !== "loading") return;
    const timer = window.setTimeout(() => {
      pendingPlay.current = false;
      resumeDescription.current = false;
      setPlayPending(false);
      setFrameState(value => value === "loading" ? "failed" : value);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [route, embed, reloadToken, frameState]);
  useEffect(() => {
    if (frameState !== "failed") return;
    pauseFilm();
    if (document.activeElement === stage.current) status.current?.focus({ preventScroll: true });
  }, [frameState, pauseFilm]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (route !== "vimeo" || event.origin !== FILM_ORIGIN || event.source !== iframe.current?.contentWindow) return;
      try {
        const message = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (!message || typeof message !== "object") return;
        if (message.event === "ready" || message.method === "ping") {
          // Both notifications can arrive for one frame. A late pong must not
          // pause a described film that already started after the ready event.
          if (!event.source || initializedPlayer.current === event.source) return;
          initializedPlayer.current = event.source;
          setFrameState("ready");
          for (const value of ["play", "playing", "pause", "ended", "error", "seeking", "seeked", "bufferstart", "bufferend", "playbackratechange", "volumechange"]) post("addEventListener", value);
          post("setMuted", runtime.current.described || runtime.current.masterMuted); post("getMuted");
          if (pendingSeek.current !== null) { post("setCurrentTime", pendingSeek.current); pendingSeek.current = null; }
          if (runtime.current.described) post("pause");
          else if (pendingPlay.current) { pendingPlay.current = false; post("play"); }
        }
        const time = filmTime(message.event === "timeupdate" || message.event === "seeked" || message.event === "seeking" ? message.data?.seconds : message.method === "getCurrentTime" || message.method === "setCurrentTime" ? message.value : undefined);
        if (time !== undefined) setSeconds(time);
        if (["play", "playing"].includes(message.event)) {
          pendingEnd.current = null;
          claimPlayback("main-film"); setPlaying(true); setPlayPending(false); setBuffering(false);
          if (!playbackStarted.current) runtime.current.onMarkRead();
          playbackStarted.current = true;
          runtime.current.onCinemaModeChange(true);
        }
        if (message.method === "getPlayed" && pendingEnd.current !== null) {
          const duration = pendingEnd.current;
          pendingEnd.current = null;
          if (coversRecording(message.value, duration)) runtime.current.onFinished();
        }
        const ended = message.event === "ended" || message.event === "finish";
        if (ended || message.event === "pause") {
          setPlaying(false);
          setBuffering(false);
          audio.current?.pause();
          runtime.current.onCinemaModeChange(false);
        }
        if (ended) {
          const duration = message.data?.duration;
          if (playbackStarted.current && typeof duration === "number" && duration > 0 && Number.isFinite(duration)) {
            pendingEnd.current = duration;
            post("getPlayed");
          }
          playbackStarted.current = false;
          pendingPlay.current = false;
          resumeDescription.current = false;
          setPlayPending(false);
          closeViewer();
        }
        if (["bufferstart", "seeking"].includes(message.event)) { setBuffering(true); audio.current?.pause(); }
        if (["bufferend", "seeked"].includes(message.event)) { setBuffering(false); post("getPaused"); post("getCurrentTime"); }
        if (message.method === "getPaused" && typeof message.value === "boolean") setPlaying(!message.value);
        if (message.event === "playbackratechange" && typeof message.data?.playbackRate === "number") setRate(message.data.playbackRate);
        const muted = ["getMuted", "setMuted"].includes(message.method) ? message.value : message.event === "volumechange" ? message.data?.muted : undefined;
        if (typeof muted === "boolean") { setSourceMuted(muted); if (!runtime.current.described) setMasterMuted(muted); }
        if (message.event === "error") {
          pendingEnd.current = null;
          if (!message.method || message.method === "play") playbackStarted.current = false;
          if (["setMuted", "getMuted"].includes(message.method) && runtime.current.described) failDescription();
          else if (message.method === "play") { pendingPlay.current = false; resumeDescription.current = false; setPlayPending(false); setPlaying(false); audio.current?.pause(); }
          else if (!message.method) { setFrameState("failed"); setPlaying(false); setPlayPending(false); runtime.current.onCinemaModeChange(false); }
        }
      } catch { /* Reject unrelated or malformed player messages. */ }
    };
    window.addEventListener("message", receive); return () => window.removeEventListener("message", receive);
  }, [route, post, failDescription, closeViewer]);
  useEffect(() => {
    if (route !== "vimeo" || frameState !== "ready") return;
    post("addEventListener", "timeupdate");
    const readClock = () => { if (document.visibilityState !== "hidden") { post("getCurrentTime"); post("getPaused"); } };
    readClock(); const clock = window.setInterval(readClock, 500);
    return () => { window.clearInterval(clock); post("removeEventListener", "timeupdate"); };
  }, [route, frameState, preferences.captions, described, expanded, post]);
  useEffect(() => {
    if (!described) { if (audio.current) { audio.current.pause(); audio.current.removeAttribute("src"); audio.current.preload = "none"; audio.current.load(); } return; }
    if (frameState === "failed" || audioFailed || frameState === "idle") return;
    if (frameState === "ready" && !sourceMuted) { post("setMuted", true); post("getMuted"); }
    if (frameState !== "ready" || !sourceMuted || !audioReady) return;
    if (resumeDescription.current) { resumeDescription.current = false; if (audio.current) audio.current.currentTime = seconds; playDescription(); post("play"); return; }
    const player = audio.current;
    if (!player) return;
    const sync = descriptionSync({ seconds, playing, buffering, rate }, player.currentTime);
    player.muted = masterMuted; player.playbackRate = sync.rate;
    if (sync.seek) player.currentTime = sync.seconds;
    if (sync.play) playDescription(); else if (!resumeDescription.current) player.pause();
  }, [described, frameState, sourceMuted, audioReady, seconds, playing, buffering, rate, masterMuted, audioFailed, post, playDescription]);
  useEffect(() => {
    if (!described || frameState !== "ready" || sourceMuted || audioFailed) return;
    const timeout = window.setTimeout(failDescription, 6000); return () => window.clearTimeout(timeout);
  }, [described, frameState, sourceMuted, audioFailed, failDescription]);
  useEffect(() => {
    if (!described || audioReady || audioFailed || frameState === "idle" || frameState === "failed") return;
    const timeout = window.setTimeout(failDescription, 15000); return () => window.clearTimeout(timeout);
  }, [described, audioReady, audioFailed, frameState, failDescription]);
  useEffect(() => {
    // Capture the audio node before React clears its ref on a language change.
    const player = audio.current;
    const onHide = () => { if (document.visibilityState === "hidden" && runtime.current.described) { player?.pause(); post("pause"); } };
    document.addEventListener("visibilitychange", onHide); return () => { document.removeEventListener("visibilitychange", onHide); player?.pause(); };
  }, [post]);
  const loadDescription = () => {
    if (!audio.current) return;
    setAudioFailed(false); setAudioReady(false);
    audio.current.preload = "auto"; audio.current.src = FILM_DESCRIPTION_AUDIO[locale]; audio.current.load();
  };
  // Log explicit opens only. The provider can emit repeated play, ready and
  // buffering events, including after an automatic platform handoff.
  const noteOpen = () => recordActivity({ kind: "film-play", id: "main", status: route });
  const startFilm = () => {
    pendingEnd.current = null;
    playbackStarted.current = false;
    noteOpen();
    claimPlayback("main-film");
    stage.current?.focus({ preventScroll: true });
    if (route === "vimeo") {
      pendingPlay.current = true;
      resumeDescription.current = described;
      setPlayPending(true);
      if (described) loadDescription();
    }
    setFrameState("loading");
    setReloadToken(value => value + 1);
  };
  const playFilm = (at = seconds) => {
    if (frameState !== "ready") { startFilm(); return; }
    if (!playing && !playPending) noteOpen();
    claimPlayback("main-film");
    if (!described) { post("play"); return; }
    setPlayPending(true); resumeDescription.current = true;
    if (audioFailed || !audio.current?.getAttribute("src")) loadDescription();
    else if (audioReady && sourceMuted) { resumeDescription.current = false; audio.current.currentTime = at; playDescription(); post("play"); }
  };
  const seekFilm = (value: number, play = true) => {
    const time = filmTime(value); if (time === undefined || route !== "vimeo") return;
    setSeconds(time); if (audioReady && audio.current) audio.current.currentTime = time;
    if (frameState === "ready") { post("setCurrentTime", time); if (play) playFilm(time); }
    else { pendingSeek.current = time; startFilm(); }
    // Seeking alone does not establish playback.
  };
  const toggleDescription = () => {
    if (described) { setDescribed(false); audio.current?.pause(); resumeDescription.current = false; post("setMuted", masterMuted); return; }
    setAudioFailed(false); setAudioReady(false); setDescribed(true);
    resumeDescription.current = playing;
    if (playing) post("pause");
    // Selecting a sound mode is not a request to start a film or download it.
    if (frameState === "ready") { loadDescription(); post("setMuted", true); post("getMuted"); }
  };
  useEffect(() => {
    // Only the initial, automatically chosen Vimeo load. Leave the reader’s
    // explicit choice and accessibility modes alone, and do not restart a
    // film that had already been playing.
    if (frameState === "failed" && !hasReady.current && !described
        && !(preferences.enabled && preferences.captions) && !expanded) {
      onInitialFallback?.();
    }
  }, [frameState, described, preferences.enabled, preferences.captions, expanded, onInitialFallback]);
  function switchPlatform() {
    const load = frameState !== "idle";
    if (load) claimPlayback("main-film");
    pauseFilm();
    onSwitch(load);
  }
  const toggleMute = () => { const value = !masterMuted; setMasterMuted(value); if (described && audio.current) audio.current.muted = value; else post("setMuted", value); };
  const onCover = !expanded && frameState === "idle" && !!embed;
  const showPlayer = frameState === "loading" || frameState === "ready";
  const playLabel = (
    <>
      <span className="film-play-symbol" aria-hidden="true">
        <svg width="18" height="20" viewBox="0 0 18 20" fill="currentColor">
          <path d="M3 2 17 10 3 18Z" />
        </svg>
      </span>
      <span>{zh ? "播放影像" : "Play film"}</span>
      <small>04:04<span className="sr-only"> · {platform}</span></small>
    </>
  );
  return <section className={`media-entrance ${cinemaMode ? "is-cinema" : ""} ${expanded ? "has-expanded-player" : ""}`}
    data-cover={onCover} data-switch={Boolean(sourceUrl && switchTarget)} data-playing={playing || playPending ? "true" : "false"} aria-labelledby="media-entrance-heading">
    <OceanCover />
    <h1 className="sr-only" id="media-entrance-heading" tabIndex={-1}>
      {text.headingLead}{text.headingEmphasis}{text.headingTail}
    </h1>
    <div className={`film-viewport ${expanded ? "is-expanded" : ""}`} ref={viewport} role={expanded ? "dialog" : undefined} aria-modal={expanded ? true : undefined} aria-label={expanded ? (zh ? "影像全屏播放" : "Full-screen film viewer") : undefined} tabIndex={expanded ? -1 : undefined}>
      {expanded && <button type="button" className="film-viewer-close" onClick={closeViewer}>{zh ? "退出全屏" : "Exit full screen"} ×</button>}
      <figure role="presentation" className={`vimeo-preview bilibili-entrance media-frame-${route === "vimeo" ? frameState : "ready"}`}>
        <div className="media-frame" ref={stage} tabIndex={-1} onPointerEnter={event => { mouseBoundary.current = event.pointerType === "mouse"; pointerWithinFrame.current = true; syncFramePointer(); }} onPointerLeave={() => { pointerWithinFrame.current = false; syncFramePointer(); }}>
          {!embed && <div className="media-status"><p role="status">{text.mediaUnavailable}</p></div>}
          {embed && frameState === "idle" && (
            <button type="button" className="film-play-poster" onClick={startFilm}>{playLabel}</button>
          )}
          {route === "vimeo" && embed && showPlayer && (
            <iframe
              ref={iframe}
              key={reloadToken}
              src={`${embed}&autoplay=0&fullscreen=0&pip=0&playsinline=1`}
              title={zh ? "Vimeo 影像" : "Vimeo film"}
              allow="autoplay"
              tabIndex={!expanded && !described && frameState === "ready" ? 0 : -1}
              aria-hidden={expanded || described || frameState !== "ready"}
              onLoad={() => { syncFramePointer(); post("ping"); }}
              onError={() => setFrameState("failed")}
            />
          )}
          {route === "bilibili" && embed && showPlayer && (
            <iframe
              key={reloadToken}
              src={embed}
              title={zh ? "哔哩哔哩影像" : "Bilibili film"}
              allow="autoplay; fullscreen; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => {
                if (frameState !== "loading") return;
                setFrameState("ready");
                // The embedded player provides no verified end event.
                // Loading it records an opening only, never a finished film.
                onMarkRead();
              }}
              onError={() => setFrameState("failed")}
            />
          )}
          {frameState === "loading" && text.mediaLoading && (
            <div className="film-loading" role="status">{text.mediaLoading}</div>
          )}
          {frameState === "failed" && (
            <div className="media-failure" ref={status} tabIndex={-1} role="status">
              <strong>{text.mediaUnavailable}</strong>
              <div>
                <button type="button" onClick={startFilm}>{text.mediaRetry}</button>
              </div>
            </div>
          )}
        </div>
        {route === "vimeo" && frameState === "ready" && <FilmCaptions locale={locale} seconds={seconds} enabled={preferences.enabled && preferences.captions} described={described} />}
        <figcaption role="presentation" className="film-route-footer">
          {sourceUrl && switchTarget && (
            <button type="button" className="film-switch" ref={switchButton} onClick={switchPlatform}>
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
                stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 6h15l-3.5-3.5M18 14H3l3.5 3.5" />
              </svg>
              {zh ? (switchTarget === "Vimeo" ? "切换至 Vimeo" : "切换至哔哩哔哩") : `Switch to ${switchTarget}`}
            </button>
          )}
          {sourceUrl && <div className="cinema-actions">
            {route === "vimeo" && <>
              {preferences.enabled && <><button type="button" className="film-captions-toggle" aria-pressed={preferences.captions} aria-label={zh ? "CC · 字幕：主片字幕" : "CC · Film captions"} onClick={() => {
                recordActivity({ kind: "captions", id: "main", status: preferences.captions ? "off" : "on" });
                update({ captions: !preferences.captions });
              }}>{zh ? "CC · 字幕" : "CC · Film captions"}</button>
              <button type="button" className="film-description-toggle" aria-pressed={described} onClick={toggleDescription}>{zh ? "画面语音描述" : "Audio description"}</button></>}
              {!expanded && <button ref={fullscreenTrigger} type="button" className="film-fullscreen-toggle" onClick={openViewer}>
                <svg className="film-tool-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M2 7V2H7 M13 2h5v5 M18 13v5h-5 M7 18H2v-5" />
                </svg><span>{zh ? "全屏" : "Full screen"}</span>
              </button>}
              {frameState === "ready" && !expanded && <button type="button" onClick={() => {
                onCinemaModeChange(!cinemaMode);
                if (!cinemaMode) {
                  if (!playing && !playPending) noteOpen();
                  post("play");
                }
              }}>{cinemaMode ? text.cinemaLeave : text.cinemaEnter}</button>}
            </>}
            {route === "bilibili" && showPlayer && <>
              <button type="button" onClick={startFilm}>
                {zh ? "重新加载" : "Reload player"}
              </button>
              <button type="button" onClick={() => {
                recordActivity({ kind: "film-stop", id: "main", status: route });
                pauseFilm();
                requestAnimationFrame(() => stage.current?.querySelector("button")?.focus({ preventScroll: true }));
              }}>
                {zh ? "收起影像" : "Close player"}
              </button>
            </>}
            <a
              className="film-source-link"
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={zh ? `穿梭至${platform}` : `Watch on ${platform}`}
              onClick={() => {
                noteOpen();
                if (route === "bilibili" && showPlayer) pauseFilm();
                onMarkRead();
              }}
            >
              <span>{zh ? `穿梭至${platform}` : <><span className="film-watch-prefix">Watch on </span>{platform}</>} ↗</span>
            </a>
          </div>}
          {!expanded && (
            <a className="film-reading-link" href="#encounter-heading"
              onClick={event => {
                if (showPlayer && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) pauseFilm();
              }}>
              {zh ? "跳至阅读" : "Skip to reading"}
              <svg aria-hidden="true" width="17" height="19" viewBox="0 0 17 19" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M8.5 2v14m-6-6 6 6 6-6" />
              </svg>
            </a>
          )}
          {route === "vimeo" && (expanded || frameState !== "idle") && <div className="film-expanded-controls film-transport" role="group" aria-label={zh ? "主片播放控制" : "Film playback controls"}>
            <button type="button" onClick={() => playing || playPending ? pauseFilm() : playFilm()}>{playing || playPending ? (zh ? "暂停影像" : "Pause film") : (zh ? "播放影像" : "Play film")}</button>
            <label><span className="sr-only">{zh ? "影像进度" : "Playback position"}</span><input type="range" disabled={frameState !== "ready"} min="0" max={Math.ceil(MAIN_FILM_SECONDS)} step="1" value={Math.floor(seconds)} aria-valuetext={`${captionTime(seconds)} / 4:04`} onChange={event => seekFilm(Number(event.target.value), false)} /></label>
            <span className="film-time" aria-hidden="true">{captionTime(seconds)} / 4:04</span><button type="button" aria-pressed={masterMuted} onClick={toggleMute}>{masterMuted ? (zh ? "取消静音" : "Unmute") : (zh ? "静音" : "Mute")}</button>
          </div>}
          {described && !audioFailed && frameState !== "idle" && frameState !== "failed" && (!audioReady || !sourceMuted) && <span className="film-audio-status" role="status">{zh ? "正在加载描述音轨…" : "Loading audio description…"}</span>}
          {audioFailed && <span className="film-audio-status" role="alert">{zh ? "描述音轨未能播放。" : "Couldn’t play the audio description."}<button type="button" onClick={() => playFilm()}>{zh ? "重试描述音轨" : "Retry audio description"}</button></span>}
        </figcaption>
      </figure>
      <audio ref={audio} preload="none" className="film-description-audio" aria-hidden="true" onCanPlay={() => setAudioReady(true)} onError={failDescription} />
    </div>
    {finished && !expanded && !cinemaMode && (
      <span className="film-played-through"><span aria-hidden="true">✓ </span>{zh ? "主片已看完" : "Main film watched"}</span>
    )}
    <MediaTextAlternative id="main-film" titleId="media-entrance-heading" locale={locale} onSeek={route === "vimeo" ? value => { update({ captions: true }); seekFilm(value); } : undefined} onAlternativePlay={() => { pauseFilm(); }} />
  </section>;
}
