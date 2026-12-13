import { useEffect, useRef, useState } from "react";
import type { PeriodAudio } from "./data/period-audio";
import { periodAudioUrl } from "./media";
import { claimPlayback, useExclusivePlayback } from "./media-coordination";

const LOAD_TIMEOUT_MS = 30_000;
const OWNER = "period-sound";

function seekAfterMetadata(player: HTMLAudioElement, seconds: number, signal: AbortSignal) {
  const seek = () => {
    const end = Number.isFinite(player.duration) ? Math.max(0, player.duration - 0.01) : seconds;
    player.currentTime = Math.min(seconds, end);
  };
  if (player.readyState >= HTMLMediaElement.HAVE_METADATA) seek();
  else player.addEventListener("loadedmetadata", seek, { once: true, signal });
}

/** A single player survives date and language changes. Each play attempt owns its
 * timeout and any deferred transcript seek, including during rapid track changes. */
export function usePeriodPlayback() {
  const playerRef = useRef<HTMLAudioElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [entry, setEntry] = useState<PeriodAudio | null>(null);
  const [status, setStatus] = useState<"paused" | "playing" | "failed">("paused");

  function cancelPending() {
    pending.current?.abort();
    pending.current = null;
  }

  function pause() {
    cancelPending();
    playerRef.current?.pause();
  }

  useExclusivePlayback(OWNER, pause);
  useEffect(() => {
    const player = playerRef.current;
    return () => {
      pending.current?.abort();
      player?.pause();
    };
  }, []);

  function fail() {
    pause();
    setStatus("failed");
  }

  function toggle(next: PeriodAudio, seconds?: number) {
    const player = playerRef.current;
    const url = periodAudioUrl(next);
    if (!player || !url) return;

    cancelPending();
    const src = new URL(url, window.location.href).href;
    const seek = seconds !== undefined && Number.isFinite(seconds) && seconds >= 0;
    const changed = entry?.id !== next.id || player.src !== src || player.error || status === "failed";
    if (changed) {
      player.src = src;
      player.load();
      setEntry(next);
      setStatus("paused");
    } else if (!seek && !player.paused) {
      player.pause();
      return;
    }

    // Pause the other track synchronously. The browser queues the native play
    // event, so waiting for it can briefly overlap the film's described audio.
    claimPlayback(OWNER);
    const attempt = new AbortController();
    pending.current = attempt;
    if (seek) seekAfterMetadata(player, seconds, attempt.signal);
    // Some publisher streams stall without an error event.
    const timeout = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    attempt.signal.addEventListener("abort", () => window.clearTimeout(timeout), { once: true });
    void player
      .play()
      .then(() => {
        if (!attempt.signal.aborted) cancelPending();
      })
      .catch((error: unknown) => {
        if (attempt.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") cancelPending();
        else fail();
      });
  }

  function stop() {
    pause();
    const player = playerRef.current;
    player?.removeAttribute("src");
    player?.load();
    setEntry(null);
    setStatus("paused");
  }

  // Listen to the native controls too. Ignore queued events from a previous source.
  const events = {
    onPlay() {
      if (playerRef.current?.paused) return;
      if (!pending.current) claimPlayback(OWNER);
      setStatus("playing");
    },
    onPause() {
      if (!playerRef.current?.paused) return;
      cancelPending();
      setStatus((previous) => (previous === "failed" ? previous : "paused"));
    },
    onEnded() {
      if (playerRef.current?.ended) setStatus("paused");
    },
    onError() {
      if (playerRef.current?.error && playerRef.current.hasAttribute("src")) fail();
    },
  };

  return { playerRef, entry, status, events, toggle, stop };
}
