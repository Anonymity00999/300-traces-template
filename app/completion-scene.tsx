import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccessibility } from "./accessibility";
import {
  earned,
  full,
  type LocalOpenings,
  type Meter,
  type Milestone,
} from "./completion";
import type { CopyLocale } from "./page-copy";

export function useMilestones(groups: Meter[], openings: LocalOpenings) {
  const previous = useRef({ groups, openings });
  const [queue, setQueue] = useState<Milestone[]>([]);
  useEffect(() => {
    const snapshot = { groups, openings };
    const added = earned(previous.current, snapshot);
    previous.current = snapshot;
    if (added.length)
      setQueue((items) => Array.from(new Set([...items, ...added])));
  }, [groups, openings]);

  const dismiss = useCallback(
    (all = false) => setQueue((items) => (all ? [] : items.slice(1))),
    [],
  );
  // An approved contribution may increase the target while the tab is away.
  const current = queue.length ? queue[0] : undefined;
  const valid =
    current === "all"
      ? groups.some((group) => group.total) &&
        groups.every((group) => !group.total || full(group))
      : groups.some((group) => group.key === current && full(group));
  useEffect(() => {
    if (current && !valid) dismiss();
  }, [current, valid, dismiss]);
  return {
    current: valid ? current : undefined,
    replay: (key: Milestone) => setQueue([key]),
    dismiss,
  };
}

type Props = {
  current?: Milestone;
  groups: Meter[];
  total: number;
  locale: CopyLocale;
  blocked: boolean;
  dismiss: (all?: boolean) => void;
};

export function CompletionScene({
  current,
  groups,
  total,
  locale,
  blocked,
  dismiss,
}: Props) {
  const [visible, setVisible] = useState(false);
  // The final item often opens in another tab. Wait for the reader to return.
  useEffect(() => {
    if (!current || blocked) {
      setVisible(false);
      return;
    }
    const sync = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => document.removeEventListener("visibilitychange", sync);
  }, [current, blocked]);

  const meter = groups.find((group) => group.key === current);
  const count = meter?.total ?? total;
  const name =
    meter?.label ?? (locale === "zh" ? "全部足迹" : "All categories");
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      lang={locale === "zh" ? "zh-CN" : "en"}
    >
      {current && visible && !blocked && (
        <Moment
          key={current}
          kind={current}
          dismiss={dismiss}
          description={
            current === "audio" || current === "film" || current === "all"
              ? locale === "zh" ? `${name} · 已全部打开` : `${name} · All opened`
              : locale === "zh" ? `${name} · 已完成` : `${name} · Complete`
          }
          count={count}
        />
      )}
    </div>,
    document.body,
  );
}

function Moment({
  kind,
  description,
  count,
  dismiss,
}: {
  kind: Milestone;
  description: string;
  count: number;
  dismiss: Props["dismiss"];
}) {
  const { reducedMotion } = useAccessibility();
  const canvas = useRef<HTMLCanvasElement>(null);
  const duration = kind === "all" ? 4350 : 3300;
  useEffect(() => {
    let stopped = false;
    let stopArt: (() => void) | undefined;
    const close = () => dismiss();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss(true);
    };
    window.addEventListener("keydown", escape);
    // The caption works on its own, including offline and on a slow connection.
    let timer = window.setTimeout(close, reducedMotion ? 2400 : duration);
    if (!reducedMotion && navigator.onLine !== false) {
      void import("./completion-art")
        .then(({ play }) => {
          const el = canvas.current;
          if (stopped || !el) return;
          stopArt = play(el, kind, duration);
          window.clearTimeout(timer);
          timer = window.setTimeout(close, duration);
        })
        .catch(() => {
          /* Keep the static status when optional artwork is unavailable. */
        });
    }
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stopArt?.();
      window.removeEventListener("keydown", escape);
    };
  }, [kind, reducedMotion, dismiss]);
  return (
    <div className="completion-scene" data-kind={kind}>
      {!reducedMotion && <canvas width={600} height={268} aria-hidden="true" ref={canvas} />}
      <div className="completion-caption">
        <span aria-hidden="true">✧</span> {description}{" "}
        <bdi>
          {count} / {count}
        </bdi>
      </div>
    </div>
  );
}
