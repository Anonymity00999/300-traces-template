"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SCRATCH_FILMS, SCRATCH_FILMS_ENABLED, scratchFilmSources, type ScratchFilm } from "./data/scratch-films";
import "./scratch-film.css";
import { recordActivity } from "./reader-activity";
import { MediaTextAlternative } from "./media-accessibility";
import { createScratchSurface, position, type Point } from "./scratch-surface";

const directions: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export function ScratchFilmEntrance({
  locale,
  revealedFilm,
  ready,
  onReveal,
  onReset,
}: {
  locale: "zh" | "en";
  revealedFilm?: ScratchFilm;
  ready: boolean;
  onReveal: (id: string) => void;
  onReset: () => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const choices = useRef<HTMLDivElement>(null);
  const zh = locale === "zh";
  const reset = () => {
    const index = revealedFilm ? SCRATCH_FILMS.indexOf(revealedFilm) : selected;
    setSelected(null);
    // Before a reveal the canvas is only local. Resetting it needs no progress write.
    if (revealedFilm) onReset();
    requestAnimationFrame(() => choices.current?.querySelectorAll("button")[index ?? 0]?.focus());
  };
  const resetButton = (
    <button className="scratch-film-reset" type="button" onClick={reset} disabled={!ready}>
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 4v6h6 M4 10a8.5 8.5 0 1 1 1.6 7.3" />
      </svg>
      {zh ? "还原" : "Reset"}
    </button>
  );
  if (!SCRATCH_FILMS_ENABLED || SCRATCH_FILMS.length !== 2) return null;
  return (
    <section id="scratch-films" className="scratch-film" aria-labelledby="scratch-film-title">
      <div className="scratch-film-heading">
        <h2 id="scratch-film-title" tabIndex={-1}>
          {zh ? "感到疲惫？来敲彩蛋！" : "Need a break? Uncover a surprise."}
        </h2>
      </div>
      {revealedFilm ? (
        <>
          <div className="scratch-film-stage is-revealed">
            <RevealedFilm key={`${revealedFilm.id}-${locale}`} film={revealedFilm} locale={locale} />
          </div>
          <div className="scratch-film-actions">{resetButton}</div>
        </>
      ) : selected === null ? (
        <div ref={choices} className="scratch-film-choices" aria-busy={!ready}>
          {SCRATCH_FILMS.map((film, i) => (
            <button
              type="button"
              className="scratch-film-choice"
              key={film.id}
              disabled={!ready}
              onClick={() => setSelected(i)}
            >
              <span className="scratch-film-choice-number" aria-hidden="true">
                0{i + 1}
              </span>
              <span className="scratch-film-choice-title">{zh ? film.titleZh : film.titleEn}</span>
            </button>
          ))}
        </div>
      ) : (
        <ScratchSurface
          key={SCRATCH_FILMS[selected].id}
          locale={locale}
          resetButton={resetButton}
          onReveal={() => {
            onReveal(SCRATCH_FILMS[selected].id);
            setSelected(null);
          }}
        />
      )}
    </section>
  );
}

function ScratchSurface({
  locale,
  resetButton,
  onReveal,
}: {
  locale: "zh" | "en";
  resetButton: React.ReactNode;
  onReveal: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ReturnType<typeof createScratchSurface>>(null);
  const pointer = useRef<{ id: number; point: Point } | null>(null);
  const keyboard = useRef<Point>({ x: 0.5, y: 0.5 });
  const opened = useRef(false);
  const lastSample = useRef(0);
  const [armed, setArmed] = useState(false);
  const [noCanvas, setNoCanvas] = useState(false);
  const [coverage, setCoverage] = useState(0);
  const [keyboardCursor, setKeyboardCursor] = useState<Point | null>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const zh = locale === "zh";

  const reveal = () => {
    if (opened.current) return;
    opened.current = true;
    pointer.current = null;
    onReveal();
  };

  useEffect(() => {
    startButton.current?.focus({ preventScroll: true });
    if (!canvas.current) return;
    const renderer = createScratchSurface(canvas.current);
    surface.current = renderer;
    setNoCanvas(!renderer);
    return () => {
      pointer.current = null;
      surface.current = null;
      renderer?.dispose();
    };
  }, []);

  const measure = (force = false) => {
    if (!surface.current || opened.current) return;
    const now = performance.now();
    if (!force && now - lastSample.current < 100) return;
    lastSample.current = now;
    const progress = surface.current.progress();
    setCoverage(progress);
    if (progress >= 1) reveal();
  };

  const point = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return position(
      (event.clientX - rect.left) / Math.max(1, rect.width),
      (event.clientY - rect.top) / Math.max(1, rect.height),
    );
  };

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!armed || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    // Some embedded canvases dispatch events without implementing capture.
    try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* Continue on the surface. */ }
    pointer.current = { id: event.pointerId, point: point(event) };
    setKeyboardCursor(null);
  };

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = pointer.current;
    if (!current || current.id !== event.pointerId || opened.current) return;
    const next = point(event);
    const pressure = event.pointerType === "pen" ? event.pressure : 0.5;
    surface.current?.scratch(current.point, next, pressure);
    current.point = next;
    measure();
  };

  const up = (event: PointerEvent<HTMLCanvasElement>) => {
    if (pointer.current?.id !== event.pointerId) return;
    if (event.type === "pointerup") move(event);
    pointer.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    measure(true);
  };

  const rest = () => {
    pointer.current = null;
    setArmed(false);
    setKeyboardCursor(null);
    requestAnimationFrame(() => startButton.current?.focus({ preventScroll: true }));
  };

  const key = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === "Escape") {
      rest();
      return;
    }
    const direction = directions[event.key];
    if (!armed || !direction || !surface.current || opened.current) return;
    event.preventDefault();
    const next = surface.current.step(keyboard.current, direction);
    surface.current.scratch(keyboard.current, next);
    keyboard.current = next;
    setKeyboardCursor(next);
    measure(true);
  };

  return (
    <div>
      <div className="scratch-film-stage">
        <div className="scratch-film-glow" aria-hidden="true" />
        <canvas
          ref={canvas}
          tabIndex={armed ? 0 : -1}
          role="group"
          aria-label={zh ? "刮画表面" : "Scratch card"}
          hidden={noCanvas}
          aria-describedby={noCanvas ? undefined : "scratch-film-help"}
          className={armed ? "is-armed" : ""}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={up}
          onBlur={() => {
            if (pointer.current) measure(true);
            pointer.current = null;
          }}
          onKeyDown={key}
        />
        {!armed && (
          <button
            ref={startButton}
            type="button"
            className="scratch-film-start"
            onClick={() => {
              if (noCanvas) return reveal();
              setArmed(true);
              requestAnimationFrame(() => canvas.current?.focus({ preventScroll: true }));
            }}
          >
            {noCanvas ? (zh ? "直接揭晓" : "Reveal now") : zh ? "开始刮开" : "Start scratching"}
          </button>
        )}
        {keyboardCursor && (
          <span
            className="scratch-film-cursor"
            aria-hidden="true"
            style={{ left: `${keyboardCursor.x * 100}%`, top: `${keyboardCursor.y * 100}%` }}
          />
        )}
      </div>
      {!noCanvas && (
        <>
          <p id="scratch-film-help" className="scratch-film-help">
            {armed
              ? zh
                ? "按住，来回刮；也可用方向键。"
                : "Press and drag back and forth, or use the arrow keys."
              : zh
                ? "一层薄蜡，等你触碰。"
                : "A thin layer of wax, waiting for your touch."}
          </p>
          <p className="scratch-film-status" role="status">
            {coverage > 0.7
              ? zh
                ? "快要透光了。"
                : "The light is about to break through."
              : coverage > 0.25
                ? zh
                  ? "痕迹正在显现。"
                  : "Traces are appearing."
                : ""}
          </p>
          <div className="scratch-film-access">
            <button type="button" onClick={reveal}>
              {zh ? "直接揭晓" : "Reveal now"}
            </button>
          </div>
        </>
      )}
      <div className="scratch-film-actions">
        {armed && (
          <button type="button" onClick={rest}>
            {zh ? "暂时放下" : "Take a break"}
          </button>
        )}
        {resetButton}
      </div>
    </div>
  );
}

function RevealedFilm({ film, locale }: { film: ScratchFilm; locale: "zh" | "en" }) {
  const zh = locale === "zh";
  const [preferred, fallback] = scratchFilmSources(film, locale);
  const [switched, setSwitched] = useState(false);
  const [current, alternate] = switched && fallback ? [fallback, preferred] : [preferred, fallback];
  const buttonRef = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (buttonRef.current || region.current)?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="scratch-film-reveal"
      ref={region}
      tabIndex={-1}
      role="region"
      aria-label={zh ? film.titleZh : film.titleEn}
    >
      <p>{zh ? film.titleZh : film.titleEn}</p>
      {current ? (
        <button
          type="button"
          className="scratch-film-watch"
          ref={buttonRef}
          aria-live="polite"
          onClick={() => {
            window.open(current.sourceUrl, "_blank", "noopener,noreferrer");
            recordActivity({ kind: "film-play", id: film.id, status: current.route });
          }}
        >
          {zh ? "穿梭" : "Watch film"}
          {alternate && (zh ? `至${current.platform}` : ` on ${current.platform}`)} ↗
        </button>
      ) : (
        <p role="status">{zh ? "影像暂不可播放。" : "This film is currently unavailable."}</p>
      )}
      {alternate && (
        <button
          type="button"
          className="scratch-film-switch"
          onClick={() => {
            recordActivity({ kind: "film", id: film.id, status: alternate.route });
            setSwitched((value) => !value);
          }}
        >
          {zh ? `切换至${alternate.platform}` : `Switch to ${alternate.platform}`}
        </button>
      )}
      <MediaTextAlternative id={film.id} locale={locale} />
    </div>
  );
}
