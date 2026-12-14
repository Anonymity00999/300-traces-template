import { mediaQuery } from "./browser-support.ts";
import { recordActivity } from "./reader-activity";
import { useRef, useState, useEffect, useCallback } from "react";
import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import { startupClockFrame } from "./spatial-clock";
import type { CSSProperties } from "react";
type StartupPhase = "show" | "leaving" | "done";
export type TimeGesture =
  | "date"
  | "encounter"
  | "read"
  | "sound"
  | "offer"
  | "restore"
  | "language"
  | "export";
type TimeEcho = {
  gesture: TimeGesture;
  motif: "sand" | "candle" | "both";
  seed: number;
  tilt: number;
  dock: "top" | "bottom";
};
const TIME_GESTURE_COPY: Record<TimeGesture, string> = {
  date: "timeGestureDate",
  encounter: "timeGestureEncounter",
  read: "timeGestureRead",
  sound: "timeGestureSound",
  offer: "timeGestureOffer",
  restore: "timeGestureRestore",
  language: "timeGestureLanguage",
  export: "timeGestureExport",
};
function timeGestureLabel(gesture: TimeGesture, text: Record<string, string>) {
  return text[TIME_GESTURE_COPY[gesture]] || text.timeGestureEncounter;
}
// The built reader already shows the clock during download. Never restart
// the full introduction once the reader mounts, even on a slow connection.
function remainingIntro() {
  if (!document.getElementById("reader-first-clock")) return 360;
  const navigation = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (navigation?.workerStart) return 0;
  return Math.max(0, 360 - (performance.now() - (navigation?.responseStart ?? 0)));
}
export function useReaderClock(reducedMotion: boolean) {
  const [hold] = useState(() => typeof document === "undefined" ? 0 : remainingIntro());
  const [startupPhase, setStartupPhase] = useState<StartupPhase>(() =>
    !hold || reducedMotion || typeof window === "undefined" || window.location.hash || mediaQuery("(prefers-reduced-motion: reduce)")?.matches
      ? "done" : "show",
  );
  const [timeGesture, setTimeGesture] = useState<TimeEcho | null>(null);
  const timeGestureTimer = useRef<number | null>(null);
  useEffect(() => {
    // One-way transitions. A preference change cannot restart the introduction.
    if (startupPhase === "done") return;
    if (reducedMotion) {
      setStartupPhase("done");
      return;
    }
    const finish = () => setStartupPhase("done");
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    for (const type of events) {
      window.addEventListener(type, finish, { passive: true });
    }
    const timer = startupPhase === "show"
      ? window.setTimeout(() => setStartupPhase("leaving"), hold)
      : window.setTimeout(finish, 420);
    return () => {
      for (const type of events) window.removeEventListener(type, finish);
      window.clearTimeout(timer);
    };
  }, [reducedMotion, startupPhase, hold]);
  const triggerTimeGesture = useCallback(
    (gesture: TimeGesture) => {
      if (reducedMotion) return;
      const motifs = ["sand", "candle", "both"] as const;
      const motif = motifs[Math.floor(Math.random() * motifs.length)];
      const tilt = Math.round((Math.random() * 8 - 4) * 10) / 10;
      // Keep transient feedback on the opposite edge from the active control.
      const anchor = document.activeElement?.getBoundingClientRect();
      const dock = anchor && anchor.top > window.innerHeight / 2 ? "top" : "bottom";
      setTimeGesture({ gesture, motif, seed: Date.now() + Math.random(), tilt, dock });
      if (timeGestureTimer.current) window.clearTimeout(timeGestureTimer.current);
      timeGestureTimer.current = window.setTimeout(() => setTimeGesture(null), 2800);
    },
    [reducedMotion],
  );
  useEffect(
    () => () => {
      if (timeGestureTimer.current) window.clearTimeout(timeGestureTimer.current);
    },
    [],
  );
  return { startupPhase, timeGesture, triggerTimeGesture };
}
export function TimeEchoView({ timeGesture, t }: { timeGesture: TimeEcho | null; t: PageCopy }) {
  if (!timeGesture) return null;
  return (
    <div
      key={timeGesture.seed}
      data-dock={timeGesture.dock}
      className={`interaction-time-echo motif-${timeGesture.motif}`}
      style={{ "--time-echo-tilt": `${timeGesture.tilt}deg` } as CSSProperties}
      role="status"
      aria-live="polite"
    >
      {timeGesture.motif !== "candle" && (
        <div className="interaction-hourglass" aria-hidden="true">
          <svg className="echo-vessel" viewBox="0 0 44 78" focusable="false">
            <path d="M8 5 Q7 25 19 35 Q23 39 19 43 Q7 53 8 73 H36 Q37 53 25 43 Q21 39 25 35 Q37 25 36 5 Z" />
            <path d="M12 10 Q12 24 20 31 M12 68 Q12 56 20 47" />
          </svg>
          <span className="interaction-hourglass-glass">
            <i className="interaction-hourglass-sand interaction-hourglass-sand-top" />
            <i className="interaction-hourglass-sand interaction-hourglass-sand-bottom" />
            <i className="interaction-hourglass-stream" />
          </span>
        </div>
      )}
      {timeGesture.motif !== "sand" && (
        <div className="candle-object" aria-hidden="true">
          <i className="candle-flame" />
          <span className="candle-wick" />
          <span className="candle-wax" />
          <i className="candle-drip" />
        </div>
      )}
      <span>{timeGestureLabel(timeGesture.gesture, t)}</span>
    </div>
  );
}

export function StartupClock({
  caption,
  phase,
}: {
  caption: string;
  phase: Exclude<StartupPhase, "done">;
}) {
  const clock = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (mediaQuery("(prefers-reduced-motion: reduce)")?.matches) return;
    let frame = 0;
    const started = performance.now();
    const animate = (now: number) => {
      const seconds = (now - started) / 1000;
      const target = clock.current;
      if (target) {
        const moment = startupClockFrame(seconds);
        target.style.setProperty("--startup-second-angle", `${moment.second}deg`);
        target.style.setProperty("--startup-minute-angle", `${moment.minute}deg`);
        target.style.setProperty("--startup-hour-angle", `${moment.hour}deg`);
      }
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return (
    <div
      className={`startup-screen held-water-startup ${phase === "leaving" ? "is-leaving" : ""}`}
      role="status"
      aria-live="polite"
    >
      <div className="startup-gradient" aria-hidden="true" />
      <div className="startup-center">
        <div className="startup-clock" ref={clock} aria-hidden="true">
          <span className="startup-clock-ring startup-clock-ring-one" />
          <span className="startup-clock-ring startup-clock-ring-two" />
          <span className="startup-clock-number startup-clock-number-12">12</span>
          <span className="startup-clock-number startup-clock-number-3">3</span>
          <span className="startup-clock-number startup-clock-number-6">6</span>
          <span className="startup-clock-number startup-clock-number-9">9</span>
          <i className="startup-clock-hand startup-clock-hour" />
          <i className="startup-clock-hand startup-clock-minute" />
          <i className="startup-clock-hand startup-clock-second" />
          <i className="startup-clock-pivot" />
        </div>
        <p className="startup-caption">{caption}</p>
      </div>
    </div>
  );
}

// The two halves of the loop must match pixel for pixel. All names remain
// in reading order, with the same type size and a gently varying baseline.
function RiverNames({authors, label}: {authors: string[]; label?: string}) {
  return (
    <div className="river-name-set" role={label ? "list" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {authors.map((author, index) => {
        const lift = 13 * Math.sin(index * 1.17) + 5 * Math.sin(index * 2.47);
        return <span
          className="river-name"
          role={label ? "listitem" : undefined}
          key={author}
          style={{"--river-rise": `${lift.toFixed(1)}px`} as CSSProperties}
        >{author}</span>;
      })}
    </div>
  );
}

function RiverSurface() {
  return (
    <svg className="river-surface" viewBox="0 0 900 148" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d="M-5 49 Q94 19 206 31 T463 26 T735 38 T914 20" />
      <path d="M-5 47 Q90 17 206 25 T463 23 T735 34 T914 14" />
      <path d="M-5 126 Q114 93 279 115 T590 110 T910 100" />
      <path d="M-5 137 Q114 96 279 120 T590 117 T910 106" />
      <path d="M-5 108 Q167 143 308 118 T610 119 T909 107" />
      <g className="river-eddy river-eddy-near">
        <path d="M74 113 C35 124 138 138 217 125 S181 113 142 117" />
        <path d="M84 114 C17 134 256 135 235 118 M118 123 Q151 129 189 121" />
      </g>
      <g className="river-eddy river-eddy-far">
        <path d="M553 29 C642 4 877 14 810 31 S600 36 643 25" />
        <path d="M592 27 C720 5 867 21 765 33 M644 28 Q674 19 739 26" />
      </g>
      <g className="river-eddy river-eddy-deep">
        <path d="M284 19 Q403 38 481 16 M415 119 Q548 94 669 120 T912 117" />
        <path d="M251 19 Q403 34 472 16 M421 122 Q542 96 665 122 T912 119" />
      </g>
    </svg>
  );
}

export function RiverLayer({
  text,
  authors,
  locale,
  depth,
}: {
  text: Record<string, string>;
  authors: string[];
  locale: Locale;
  depth: number;
}) {
  const [paused, setPaused] = useState(false);
  const pauseLabel =
    locale === "zh"
      ? paused
        ? "继续流动"
        : "暂停流动"
      : paused
        ? "Resume scrolling names"
        : "Pause scrolling names";
  return (
    <section className="trace-river" aria-labelledby="trace-river-heading">
      <div className="section-heading">
        <h2 id="trace-river-heading">{text.riverHeading}</h2>
        <button
          className="river-pause"
          type="button"
          aria-label={pauseLabel}
          title={pauseLabel}
          aria-pressed={paused}
          onClick={() => {
            recordActivity({ kind: paused ? "river-resume" : "river-pause" });
            setPaused((value) => !value);
          }}
        >
          <span aria-hidden="true">{paused ? "▷" : "Ⅱ"}</span>
        </button>
      </div>
      {authors.length ? (
        <div
          className={`river-stage ${paused ? "is-paused" : ""}`}
          style={{ "--river-depth": depth.toFixed(3) } as CSSProperties}
          tabIndex={0}
          role="region"
          aria-label={text.riverHeading}
        >
          <RiverSurface />
          <div className="river-glint" aria-hidden="true" />
          <div className="river-name-track">
            <RiverNames authors={authors} label={text.riverHeading} />
            <RiverNames authors={authors} />
          </div>
        </div>
      ) : (
        <p className="period-empty">{text.riverNote}</p>
      )}
    </section>
  );
}
