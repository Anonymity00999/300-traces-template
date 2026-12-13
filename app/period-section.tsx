"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import "./period-layout.css";
import { readerPhotos } from "./reader-images";
import { shouldWaitForPhoto } from "./reader-delivery";
import type { PublicContribution } from "./contribution-logic";
import { ContributionLayer } from "./contributions";
import { ARCHIVE_CONFIG } from "./data/archive-config";
import type { PeriodEvent } from "./data/period-events";
import { PERIOD_IMAGES, type PeriodImage } from "./data/period-images";
import type { Trace } from "./data/trace-types";
import { PeriodTimeline } from "./held-water";
import { openingLink } from "./opening-link";
import type { CopyLocale, PageCopy } from "./page-copy";
import { formatPeriodDate, traceDisplayTitle, traceSourceLabel } from "./reader-labels";
import {
  ensurePeriodImage,
  hasTraceExcerpt,
  periodImageSelection,
  periodSelection,
  traceId,
  type ImageDraw,
} from "./reading-logic";

const dates = ARCHIVE_CONFIG.period.dates;
const approvedImages = PERIOD_IMAGES.filter((image) => image.status === "approved");
const firstImageDate = approvedImages[0]?.date;
export const INITIAL_PERIOD_DATE = firstImageDate || dates[0];

type Labels = { locale: CopyLocale; t: PageCopy };
type Day = { date: string; traces: Trace[] };
type SetIds = Dispatch<SetStateAction<string[]>>;
type PeriodProps = Labels & {
  allTraces: readonly Trace[];
  periodDate: string;
  setPeriodDate: (day: string) => void;
  publicEventEntries: readonly PeriodEvent[];
  contributionIds: ReadonlySet<string>;
  contributions: readonly PublicContribution[];
  localStorageHydrated: boolean;
  periodImageReadIds: readonly string[];
  periodArticleReadIds: readonly string[];
  setPeriodImageReadIds: SetIds;
  setPeriodArticleReadIds: SetIds;
  order: number;
  onOpen: (kind: "image" | "event", id: string) => void;
  onTrace: (trace: Trace) => void;
};

// Encounters advance the daily draw. Only following a source records an opening.
function useImageDraw(date: string, props: PeriodProps) {
  const { localStorageHydrated, periodImageReadIds, setPeriodImageReadIds } = props;
  const pool = useMemo(() => approvedImages.filter((image) => image.date === date), [date]);
  const seen = useMemo(() => new Set(periodImageReadIds), [periodImageReadIds]);
  const [draw, setDraw] = useState<ImageDraw>({ currentId: null, cycleIds: [] });
  const current = pool.find((image) => image.id === draw.currentId);
  // Settle a new date before paint to avoid briefly showing the empty state.
  useLayoutEffect(() => {
    if (localStorageHydrated) setDraw((previous) => ensurePeriodImage(pool, seen, previous));
  }, [localStorageHydrated, pool, seen]);

  const seenPhoto = useCallback((id: string) => {
    setPeriodImageReadIds((ids) => ids.includes(id) ? ids : [...ids, id]);
  }, [setPeriodImageReadIds]);

  return {
    current,
    seenPhoto,
    available: pool.length > 0,
    seenCount: seen.size,
    refresh: () => setDraw((previous) => periodImageSelection(pool, seen, previous)),
  };
}

function useArticleDraw(pool: Trace[], props: PeriodProps) {
  const { localStorageHydrated, periodArticleReadIds, setPeriodArticleReadIds } = props;
  const byId = useMemo(() => new Map(pool.map((trace) => [traceId(trace), trace])), [pool]);
  const seen = useMemo(() => new Set(periodArticleReadIds), [periodArticleReadIds]);
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    if (!localStorageHydrated) return;
    if (!pool.length) {
      if (ids.length) setIds([]);
      return;
    }
    if (!ids.length || !ids.every((id) => byId.has(id))) {
      setIds(periodSelection(pool, seen, ids).map(traceId));
    }
  }, [localStorageHydrated, pool, byId, ids, seen]);

  useEffect(() => {
    if (!ids.length || !ids.every((id) => byId.has(id))) return;
    setPeriodArticleReadIds((previous) => {
      const fresh = ids.filter((id) => !previous.includes(id));
      return fresh.length ? [...previous, ...fresh] : previous;
    });
  }, [ids, byId, setPeriodArticleReadIds]);

  return {
    current: ids.length
      ? ids.map((id) => byId.get(id)).filter((trace) => trace !== undefined)
      : pool.slice(0, 3),
    seenCount: pool.filter((trace) => seen.has(traceId(trace))).length,
    refresh: () => setIds((previous) => periodSelection(pool, seen, previous).map(traceId)),
  };
}

function caption(image: PeriodImage, locale: CopyLocale) {
  return locale === "en" ? image.captionEn || image.caption : image.caption;
}

type PhotoProps = Labels & {
  image: PeriodImage;
  onSeen: (id: string) => void;
  onOpen: PeriodProps["onOpen"];
};

function Photograph({ image, locale, t, onOpen, onSeen }: PhotoProps) {
  const preview = readerPhotos[image.imageUrl];
  const [state, setState] = useState<"loading" | "original" | "ready" | "failed">("loading");
  const [url, setUrl] = useState(preview?.url ?? image.imageUrl);
  const failed = state === "failed";
  const element = useRef<HTMLImageElement>(null);
  const [nearby, setNearby] = useState(() => !shouldWaitForPhoto());
  useEffect(() => {
    if (nearby || !element.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setNearby(true);
    }, { rootMargin: "320px 0px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [nearby]);
  // Only count a successfully loaded photograph once it reaches the viewport.
  // Opening the source remains a separate, explicit action.
  useEffect(() => {
    if (state !== "ready" || !element.current) return;
    if (typeof IntersectionObserver === "undefined") return onSeen(image.id);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.target === element.current) {
        observer.disconnect();
        onSeen(image.id);
      }
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [state, image.id, onSeen]);
  const title = caption(image, locale);
  const alt = (locale === "en" && image.altEn) || image.alt || image.caption;
  const credit = (locale === "en" && image.creditEn) || image.credit || image.sourceLabel;
  const source = {
    href: image.sourceUrl,
    "aria-label": `${t.periodImageOpen}: ${title}`,
    target: "_blank",
    rel: "noreferrer",
    ...openingLink(() => onOpen("image", image.id)),
  };

  return (
    <figure className="period-image-card">
      <div className="period-image-stack">
        <a
          className={`period-image-primary${failed ? " is-unavailable" : ""}`}
          data-state={state}
          aria-busy={state === "loading" || state === "original"}
          {...source}
        >
          <img
            ref={element}
            src={nearby ? url : undefined}
            alt={alt}
            width={preview?.width}
            height={preview?.height}
            hidden={failed}
            // Once eligible, start the selected rendition immediately. The
            // visible-only observer remains separate from the preload margin.
            loading="eager"
            fetchPriority="low"
            decoding="async"
            onLoad={() => setState("ready")}
            onError={() => {
              if (url === image.imageUrl) setState("failed");
              else {
                setState("original");
                setUrl(image.imageUrl);
              }
            }}
          />
          <span className="image-unavailable">
            {locale === "en" ? "Image temporarily unavailable" : "图片暂时无法加载"}
          </span>
        </a>
      </div>
      <figcaption>
        <div>
          <strong>{title}</strong>
          <small>
            {t.periodImageCredit}{locale === "zh" ? "：" : ": "}{credit}
          </small>
        </div>
        <div className="period-content-actions">
          <a {...source}>{t.periodImageOpen} ↗</a>
        </div>
      </figcaption>
    </figure>
  );
}

type ImagesProps = Labels & {
  date: string;
  draw: ReturnType<typeof useImageDraw>;
  onOpen: PeriodProps["onOpen"];
  onSelect: PeriodProps["setPeriodDate"];
  onRefresh: () => void;
};

function Images({ date, draw, locale, t, onOpen, onSelect, onRefresh }: ImagesProps) {
  const refresh = useRef<HTMLButtonElement>(null);
  const previousTop = useRef<number | null>(null);
  // A longer caption can wrap onto extra lines on a phone. Keep the refresh control
  // under the pointer without moving focus or constraining caption height.
  useLayoutEffect(() => {
    const top = previousTop.current;
    previousTop.current = null;
    if (top === null || !refresh.current) return;
    const delta = refresh.current.getBoundingClientRect().top - top;
    if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: "instant" });
  }, [draw.current?.id]);

  return (
    <div className="period-image-layer">
      <div className="section-heading">
        <div>
          <h3 className="eyebrow">{t.periodImageTitle}</h3>
        </div>
        <span className="period-image-date">{formatPeriodDate(date, locale)}</span>
      </div>
      {draw.current ? (
        <Photograph key={draw.current.id} image={draw.current} onSeen={draw.seenPhoto} {...{ locale, t, onOpen }} />
      ) : draw.available ? (
        <div className="period-image-stack" aria-busy="true" />
      ) : (
        <div className="period-image-empty">
          <p>{t.periodImageEmpty}</p>
          {firstImageDate && firstImageDate !== date && (
            <button className="read-button" type="button" onClick={() => onSelect(firstImageDate)}>
              {locale === "zh"
                ? `前往有图片的${formatPeriodDate(firstImageDate, locale)}`
                : `See images from ${formatPeriodDate(firstImageDate, locale)}`}
            </button>
          )}
        </div>
      )}
      <div className="period-image-controls">
        <button
          ref={refresh}
          className="draw-button"
          type="button"
          disabled={!draw.available}
          onClick={(event) => {
            previousTop.current = event.currentTarget.getBoundingClientRect().top;
            onRefresh();
          }}
        >
          <span aria-hidden="true">↻</span> {t.periodImageRandom}
        </button>
        <span>
          {locale === "zh" ? "看过 " + draw.seenCount + " 张" : draw.seenCount + " seen"}
        </span>
      </div>
    </div>
  );
}

type ArticlesProps = Labels & {
  day: Day;
  draw: ReturnType<typeof useArticleDraw>;
  onTrace: PeriodProps["onTrace"];
  onRefresh: () => void;
};

function Articles({ day, draw, locale, t, onTrace, onRefresh }: ArticlesProps) {
  const zh = locale === "zh";
  return (
    <>
      <div className="period-article-heading">
        <div>
          <h3 className="eyebrow">{zh ? "日期文章" : "Posts by date"}</h3>
        </div>
        <button
          className="draw-button period-article-refresh"
          type="button"
          disabled={!day.traces.length}
          onClick={onRefresh}
        >
          <span aria-hidden="true">↻</span> {zh ? "遇见另一组文章" : "Show other posts"}
        </button>
      </div>
      {day.traces.length ? (
        <>
          <div className="period-article-meta">
            <p className="period-date">
              {formatPeriodDate(day.date, locale)} · {day.traces.length} {t.periodCount}
            </p>
            <span>
              {draw.seenCount} {zh ? "篇已经遇见" : "seen"}
            </span>
          </div>
          <div className="period-fragments">
            {draw.current.map((trace) => (
              <article className="period-fragment" key={traceId(trace)}>
                <a
                  className="period-fragment-main"
                  href={trace.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  {...openingLink(() => onTrace(trace))}
                >
                  <span className="period-fragment-meta">
                    {traceSourceLabel(trace.sourceLabel, locale)}
                    {trace.author ? ` · ${trace.author}` : ""}
                  </span>
                  <strong>{traceDisplayTitle(trace, locale)}</strong>
                  {hasTraceExcerpt(trace.excerpt) && (
                    <span
                      className="period-fragment-excerpt"
                      lang={!zh && trace.excerptEn ? "en" : "zh-CN"}
                    >
                      {zh ? trace.excerpt : trace.excerptEn || trace.excerpt}
                    </span>
                  )}
                  <b className="period-fragment-open">{t.open} ↗</b>
                </a>
              </article>
            ))}
          </div>
        </>
      ) : (
        <p className="period-empty">{t.periodEmpty}</p>
      )}
    </>
  );
}

type EventsProps = Labels & {
  entries: PeriodEvent[];
  onOpen: PeriodProps["onOpen"];
};

function Events({ entries, locale, t, onOpen }: EventsProps) {
  return (
    <div className="period-events" aria-labelledby="period-events-heading">
      <div className="period-article-heading">
        <div>
          <h3 className="eyebrow" id="period-events-heading">
            {t.periodEventsTitle}
          </h3>
        </div>
      </div>
      {entries.length ? (
        <div className="period-event-list">
          {entries.map((event) => (
            <article className="period-event" key={event.id}>
              <a
                className="period-event-main"
                href={event.sourceUrl}
                target="_blank"
                rel="noreferrer"
                {...openingLink(() => onOpen("event", event.id))}
              >
                <span className="period-fragment-meta">{traceSourceLabel(event.sourceLabel, locale)}</span>
                <strong>{locale === "en" ? event.titleEn : event.titleZh}</strong>
                <span>{locale === "en" ? event.excerptEn : event.excerptZh}</span>
                <b>{t.periodEventOpen} ↗</b>
              </a>
            </article>
          ))}
        </div>
      ) : (
        <p className="period-empty">{t.periodEmpty}</p>
      )}
    </div>
  );
}

export function PeriodSection(props: PeriodProps) {
  const {
    allTraces,
    periodDate,
    setPeriodDate,
    locale,
    t,
    publicEventEntries,
    contributionIds,
    contributions,
    order,
    onOpen,
    onTrace,
  } = props;
  const days = useMemo(
    () =>
      dates.map((date) => ({
        date,
        traces: allTraces.filter((trace) => trace.createdAt?.slice(0, 10) === date),
      })),
    [allTraces],
  );
  const day = days.find((entry) => entry.date === periodDate) ?? days[0];
  const images = useImageDraw(day.date, props);
  const articles = useArticleDraw(day.traces, props);
  const events = publicEventEntries.filter(
    (event) => event.date === day.date && !contributionIds.has(event.id),
  );
  const submitted = contributions.filter((item) => item.date === day.date);

  const [announcement, announce] = useState<"image" | "articles" | null>(null);
  useEffect(() => announce(null), [day.date]);
  const zh = locale === "zh";
  let update = "";
  if (announcement === "image" && images.current) {
    update = `${zh ? "图片" : "Image"}: ${caption(images.current, locale)}`;
  } else if (announcement === "articles") {
    update = `${zh ? "文章" : "Posts"}: ${articles.current.map((trace) => traceDisplayTitle(trace, locale)).join("; ")}`;
  }

  return (
    <section
      className="period-section"
      data-content-section="period"
      style={{ order }}
      aria-labelledby="period-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="period-heading" tabIndex={-1}>
            {t.periodHeading}
          </h2>
        </div>
        {t.periodIntro && <span className="period-intro">{t.periodIntro}</span>}
        <time className="month-label" dateTime={day.date.slice(0, 7)}>
          {new Intl.DateTimeFormat(zh ? "zh-CN" : "en", {
            month: "long", year: "numeric", timeZone: "UTC",
          }).format(new Date(day.date))}
        </time>
      </div>
      <p className="sr-only" role="status" aria-atomic="true">
        {update}
      </p>
      <PeriodTimeline
        entries={days}
        selected={day.date}
        locale={locale}
        label={t.periodTitle}
        onSelect={setPeriodDate}
      />
      <div id="period-content" role="tabpanel" aria-labelledby={`date-tab-${day.date}`} tabIndex={0}>
        <Images
          {...{ locale, t, onOpen }}
          draw={images}
          date={day.date}
          onSelect={setPeriodDate}
          onRefresh={() => {
            images.refresh();
            announce("image");
          }}
        />
        <div className="period-memory">
          <Articles
            {...{ locale, t, onTrace, day }}
            draw={articles}
            onRefresh={() => {
              articles.refresh();
              announce("articles");
            }}
          />
          <Events {...{ locale, t, onOpen }} entries={events} />
          <ContributionLayer items={submitted} locale={locale} onOpen={(id) => onOpen("event", id)} />
        </div>
      </div>
    </section>
  );
}
