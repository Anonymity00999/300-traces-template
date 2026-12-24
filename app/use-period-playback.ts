import { useEffect, useRef, useState } from "react";
import type { PeriodAudio } from "./data/period-audio";
import { periodAudioUrl } from "./media";
import { activityPass, recordActivity } from "./reader-activity";
import { claimPlayback, useExclusivePlayback } from "./media-coordination";

const LOAD_TIMEOUT_MS = 30_000;
type AudioStatus = "paused" | "loading" | "playing" | "buffering" | "failed";

function seekAfterMetadata(player: HTMLAudioElement, seconds: number, signal: AbortSignal) {
  const seek = () => {
    // Older web views can ignore the signal option and fire on the next track.
    if (signal.aborted) return;
    const end = Number.isFinite(player.duration) ? Math.max(0, player.duration - 0.01) : seconds;
    player.currentTime = Math.min(seconds, end);
  };
  if (player.readyState >= HTMLMediaElement.HAVE_METADATA) seek();
  else player.addEventListener("loadedmetadata", seek, { once: true, signal });
}

/** Both the archive and ambient tracks wait for "playing" before showing playback.
 * One wait owns its timeout and any deferred seek, even on rapid track changes. */
export function useAudioPlayback(owner: string) {
  const playerRef = useRef<HTMLAudioElement>(null);
  const pending = useRef<AbortController | null>(null);
  const requested = useRef<{ id: string; pass: string | null; src: string; onRead?: (id: string) => void } | null>(null);
  const [status, setStatus] = useState<AudioStatus>("paused");

  function cancelPending() {
    requested.current = null;
    pending.current?.abort();
    pending.current = null;
  }

  function paused() {
    cancelPending();
    setStatus(previous => previous === "failed" ? previous : "paused");
  }

  function pause() {
    playerRef.current?.pause();
    paused();
  }

  // Automatic stops (another player, cancellation, failure) are not user pauses.
  function pauseByReader(id = owner) {
    if (playerRef.current && !playerRef.current.paused && (status === "playing" || status === "buffering"))
      recordActivity({ kind: "audio-pause", id });
    pause();
  }

  useExclusivePlayback(owner, pause);
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      requested.current = null;
      pending.current?.abort();
      player?.pause();
    };
  }, []);

  function fail() {
    pause();
    setStatus("failed");
  }

  function beginWait() {
    if (pending.current) return pending.current;
    const attempt = new AbortController();
    pending.current = attempt;
    // Some publisher streams stall without an error. Repeated waiting events
    // must not keep pushing the deadline forward.
    const timeout = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    attempt.signal.addEventListener("abort", () => window.clearTimeout(timeout), { once: true });
    return attempt;
  }

  function start(seconds?: number, id = owner, onRead?: (id: string) => void) {
    const player = playerRef.current;
    if (!player) return;
    const earlier = requested.current;
    cancelPending();
    claimPlayback(owner);
    const attempt = beginWait();
    // A load attempt is not a listen. Only a confirmed start may consume
    // this gesture, once, even if buffering produces more playing events.
    if (player.paused) requested.current = { id, pass: activityPass(), src: player.src, onRead };
    else if (earlier?.id === id && earlier.src === player.src) requested.current = earlier;
    setStatus(player.paused ? "loading" : "buffering");
    if (seconds !== undefined) seekAfterMetadata(player, seconds, attempt.signal);
    void player.play().then(() => {
      // A seek during playback may resolve without another playing event.
      if (!requested.current && !attempt.signal.aborted && !player.seeking && player.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA)
        playing();
    }).catch((error: unknown) => {
      if (attempt.signal.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") pause();
      else fail();
    });
  }

  function playing() {
    const player = playerRef.current;
    if (!player || player.paused || player.error || player.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const intent = requested.current;
    if (intent && (intent.src !== player.src || (player.currentSrc && player.currentSrc !== intent.src))) return;
    cancelPending();
    setStatus("playing");
    if (intent && intent.pass === activityPass()) {
      recordActivity({ kind: "audio-play", id: intent.id }, intent.pass);
      intent.onRead?.(intent.id);
    }
  }

  function waiting() {
    const player = playerRef.current;
    if (!player || player.paused || player.ended || player.error) return;
    beginWait();
    setStatus(previous => previous === "playing" || previous === "buffering" ? "buffering" : "loading");
  }

  // Listen to the native controls too. Ignore queued events from a previous source.
  const events = {
    onPlay() {
      if (playerRef.current?.paused || pending.current) return;
      claimPlayback(owner);
      waiting();
    },
    onPlaying: playing,
    onWaiting: waiting,
    onSeeking: waiting,
    onSeeked() {
      if (!requested.current && playerRef.current && playerRef.current.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) playing();
    },
    onPause() {
      if (playerRef.current?.paused) paused();
    },
    onEnded() {
      if (playerRef.current?.ended) paused();
    },
    onError() {
      const player = playerRef.current;
      if (player?.error && player.hasAttribute("src") && (pending.current || status === "playing")) fail();
    },
  };

  return { playerRef, status, events, start, pauseByReader };
}

/** The archive uses one player across date and language changes. */
export function usePeriodPlayback() {
  const { playerRef, status, events, start, pauseByReader } = useAudioPlayback("period-sound");
  const [entry, setEntry] = useState<PeriodAudio | null>(null);

  function toggle(next: PeriodAudio, seconds?: number, onRead?: (id: string) => void) {
    const player = playerRef.current;
    const url = periodAudioUrl(next);
    if (!player || !url) return;
    const src = new URL(url, window.location.href).href;
    const seek = seconds !== undefined && Number.isFinite(seconds) && seconds >= 0;
    if (entry?.id !== next.id || player.src !== src || player.error || status === "failed") {
      player.src = src;
      player.load();
      setEntry(next);
    } else if (!seek && !player.paused) {
      return pauseByReader(next.id);
    }
    start(seek ? seconds : undefined, next.id, onRead);
  }

  function stop() {
    pauseByReader(entry?.id);
    const player = playerRef.current;
    player?.removeAttribute("src");
    player?.load();
    setEntry(null);
  }

  const activeStatus: AudioStatus = entry ? status : "paused";
  return { playerRef, entry, status: activeStatus, events, toggle, stop };
}
