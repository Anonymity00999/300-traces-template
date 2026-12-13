import { useRef, useState, useEffect, useCallback } from "react";
import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import type { Trace, TraceType } from "./data/trace-types";
import { traceId as idOf } from "./reading-logic";
import {
  hasTraceExcerpt,
  traceCandidates,
  nextTraceId,
  translationFor,
  type TraceTranslation,
} from "./reading-logic";
import { typeLabel, traceDisplayTitle, traceSourceLabel } from "./reader-labels";
import { EXCERPT_TRANSLATIONS } from "./data/excerpt-translations";
import { openingLink } from "./opening-link";
type Filter = "all" | TraceType;
function formatId(id: number) {
  return String(id).padStart(3, "0");
}
declare global {
  interface Window {
    Translator?: {
      availability: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
      create: (options: {
        sourceLanguage: string;
        targetLanguage: string;
      }) => Promise<{ translate: (text: string) => Promise<string>; destroy?: () => void }>;
    };
  }
}
export function EncounterSection({
  allTraces,
  locale,
  t,
  readSet,
  order,
  onDraw,
  onRead,
}: {
  allTraces: Trace[];
  locale: Locale;
  t: PageCopy;
  readSet: Set<string>;
  order: number;
  onDraw: () => void;
  onRead: (trace: Trace) => void;
}) {
  const archiveTotal = allTraces.length;
  const [filter, setFilter] = useState<Filter>("all");
  const [currentId, setCurrentId] = useState("1");
  const [translationResult, setTranslation] = useState<TraceTranslation | null>(null);
  const encounteredThisVisit = useRef(new Set<string>());
  const [isTranslating, setIsTranslating] = useState(false);
  const currentTrace = allTraces.find((trace) => idOf(trace) === currentId) ?? allTraces[0];
  const translation = translationFor(currentTrace, translationResult);
  useEffect(() => {
    if (currentTrace) encounteredThisVisit.current.add(idOf(currentTrace));
  }, [currentTrace]);
  useEffect(() => {
    setTranslation(null);
    setIsTranslating(false);
    if (
      locale !== "en" ||
      !currentTrace ||
      !hasTraceExcerpt(currentTrace.excerpt) ||
      (currentTrace.titleEn && currentTrace.excerptEn) ||
      EXCERPT_TRANSLATIONS[currentTrace.sourceId] === null ||
      !window.Translator
    )
      return;
    let live = true;
    let translator: { translate: (text: string) => Promise<string>; destroy?: () => void } | undefined;
    const releaseTranslator = () => {
      translator?.destroy?.();
      translator = undefined;
    };
    setIsTranslating(true);
    const timeout = window.setTimeout(() => {
      live = false;
      setIsTranslating(false);
      releaseTranslator();
    }, 12000);
    void (async () => {
      try {
        const options = { sourceLanguage: "zh", targetLanguage: "en" };
        const availability = await window.Translator?.availability(options);
        if (!live || (availability !== "available" && availability !== "downloadable")) return;
        translator = await window.Translator?.create(options);
        if (!translator || !live) return;
        const [title, excerpt] = await Promise.all([
          currentTrace.titleEn
            ? Promise.resolve(currentTrace.titleEn)
            : translator.translate(currentTrace.title),
          currentTrace.excerptEn
            ? Promise.resolve(currentTrace.excerptEn)
            : translator.translate(currentTrace.excerpt),
        ]);
        if (live) setTranslation({ traceId: idOf(currentTrace), title, excerpt });
      } catch {
        /* original wording stays visible */
      } finally {
        window.clearTimeout(timeout);
        releaseTranslator();
        if (live) setIsTranslating(false);
      }
    })();
    return () => {
      live = false;
      window.clearTimeout(timeout);
      releaseTranslator();
    };
  }, [currentTrace, locale]);

  const candidatesFor = useCallback(
    (nextFilter: Filter) =>
      traceCandidates(allTraces, nextFilter, readSet, idOf(currentTrace), encounteredThisVisit.current),
    [allTraces, currentTrace, readSet],
  );
  const draw = useCallback(
    (nextFilter = filter) => {
      const candidates = candidatesFor(nextFilter);
      if (!candidates.length) return;
      // The functional update sees the latest card even when a phone receives
      // two taps before React has painted the first new trace.
      setCurrentId((visibleId) => nextTraceId(candidates, visibleId));
      onDraw();
    },
    [candidatesFor, filter, onDraw],
  );
  const chooseFilter = (value: Filter) => {
    setFilter(value);
    draw(value);
  };

  const displayTitle = traceDisplayTitle(
    currentTrace,
    locale,
    locale === "en"
      ? (translation?.title ?? currentTrace.titleEn ?? currentTrace.title)
      : currentTrace.title,
  );
  const currentExcerptIsOriginal = locale === "en" && !translation?.excerpt && !currentTrace.excerptEn;
  const displayExcerpt =
    locale === "en"
      ? (translation?.excerpt ?? currentTrace.excerptEn ?? currentTrace.excerpt)
      : currentTrace.excerpt;
  return (
    <section className="encounter-section" data-content-section="encounter" style={{ order: order }}>
      <div className="encounter-topline">
        <div>
          {t.next && <p className="eyebrow">{t.next}</p>}
          <h2 id="encounter-heading" tabIndex={-1}>
            {filter === "all" ? t.all : typeLabel(filter, t)}
          </h2>
        </div>
      </div>
      <p className="sr-only" role="status" aria-atomic="true">
        {currentTrace
          ? `${typeLabel(currentTrace.type, t)}: ${traceDisplayTitle(currentTrace, locale)}`
          : ""}
      </p>
      <div className="filter-row" role="group" aria-label={locale === "zh" ? "痕迹类型" : "Trace type"}>
        {(["all", "idea", "article", "answer"] as Filter[]).map((item) => (
          <button
            className={`filter-button ${filter === item ? "is-active" : ""}`}
            key={item}
            aria-pressed={filter === item}
            onClick={() => chooseFilter(item)}
            type="button"
          >
            {item === "all" ? (locale === "zh" ? "全部" : "All") : typeLabel(item, t)}
          </button>
        ))}
      </div>
      <div className="trace-card" role="article" aria-labelledby="current-trace-title">
        <div className="trace-card-header">
          <span className="trace-number">
            {formatId(currentTrace.id)} / {archiveTotal}
          </span>
          <span className={`trace-type trace-type-${currentTrace.type}`}>
            <span className="type-dot" /> {typeLabel(currentTrace.type, t)}
          </span>
        </div>
        <div className="trace-card-body" key={`${currentId}-${locale}`}>
          <p className="trace-source">
            {currentTrace.sourceLabel === "新的参考" ? t.source : traceSourceLabel(currentTrace.sourceLabel, locale)}
            {currentTrace.author ? ` · ${currentTrace.author}` : ""}
          </p>
          <h3 id="current-trace-title">{displayTitle}</h3>
          {hasTraceExcerpt(displayExcerpt) && (
            <p
              className={`trace-excerpt ${currentExcerptIsOriginal ? "is-original" : ""}`}
              lang={currentExcerptIsOriginal || locale === "zh" ? "zh-CN" : "en"}
            >
              {currentExcerptIsOriginal ? (
                <>
                  <span className="translation-origin" lang={locale}>
                    {t.original}
                  </span>
                  {currentTrace.excerpt}
                </>
              ) : (
                <>“{displayExcerpt}”</>
              )}
            </p>
          )}
          {locale === "en" && isTranslating && !translation && (
            <p className="translation-note" role="status">{t.translateLoading}</p>
          )}
          <div className="topic-list">
            {currentTrace.topics?.map((topic) => (
              <span key={topic}>#{topic}</span>
            ))}
          </div>
        </div>
        <div className="trace-card-actions">
          <a
            {...openingLink(() => onRead(currentTrace))}
            className="open-button"
            href={currentTrace.sourceUrl}
            aria-label={`${t.open}: ${traceDisplayTitle(currentTrace, locale)}`}
            target="_blank"
            rel="noreferrer"
          >
            {t.open} <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>
      <button className="draw-button" onClick={() => draw()} type="button">
        <span aria-hidden="true">↻</span> {t.draw}
      </button>
    </section>
  );
}
