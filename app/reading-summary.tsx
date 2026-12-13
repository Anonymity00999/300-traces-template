import { filmForLocale } from "./media";
import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import type { Trace } from "./data/trace-types";
import { traceIsRead as isReadId } from "./reading-logic";
import type { PeriodEvent } from "./data/period-events";
import type { RelatedLink } from "./data/site-settings";
import type { SyncState } from "./use-reading-progress";
import { typeLabel } from "./reader-labels";
import {
  approvedImages,
  approvedAudio,
  readableKey,
  type ReadableKind,
  vimeoUrl,
  bilibiliVideoUrl,
} from "./reader-catalog";
import { SCRATCH_FILMS_ENABLED, SCRATCH_FILMS, openedScratchFilms } from "./data/scratch-films";
export function ReadingSummary({
  t,
  locale,
  allTraces,
  publicEventEntries,
  relatedLinks,
  readSet,
  syncState,
}: {
  t: PageCopy;
  locale: Locale;
  allTraces: Trace[];
  publicEventEntries: PeriodEvent[];
  relatedLinks: RelatedLink[];
  readSet: Set<string>;
  syncState: SyncState;
}) {
  const hasFilm = Boolean(filmForLocale(locale, vimeoUrl, bilibiliVideoUrl).sourceUrl);
  const filmTotal = Number(hasFilm) + (SCRATCH_FILMS_ENABLED ? SCRATCH_FILMS.length : 0);
  const filmRead =
    Number(hasFilm && readSet.has(readableKey("film", "main"))) +
    (SCRATCH_FILMS_ENABLED ? openedScratchFilms(readSet).length : 0);
  const counts = {
    idea: { total: 0, read: 0 },
    article: { total: 0, read: 0 },
    answer: { total: 0, read: 0 },
  };
  for (const trace of allTraces) {
    counts[trace.type].total++;
    if (isReadId(readSet, trace)) counts[trace.type].read++;
  }
  function count(
    key: Exclude<ReadableKind, "trace" | "guestbook" | "film">,
    label: string,
    items: readonly { id: string }[],
  ) {
    return {
      key,
      label,
      total: items.length,
      read: items.filter((item) => readSet.has(readableKey(key, item.id))).length,
    };
  }
  const progressGroups = [
    ...(["idea", "article", "answer"] as const).map((key) => ({
      key,
      label: typeLabel(key, t),
      ...counts[key],
    })),
    count("image", t.labelImage, approvedImages),
    count("event", t.labelEvent, publicEventEntries),
    count("audio", t.labelAudio, approvedAudio),
    ...(filmTotal ? [{ key: "film", label: t.labelFilm, total: filmTotal, read: filmRead }] : []),
    count("link", t.labelLink, relatedLinks),
  ];
  const total = progressGroups.reduce((n, item) => n + item.total, 0);
  const totalRead = progressGroups.reduce((n, item) => n + item.read, 0);

  const percent = total ? Math.round((totalRead / total) * 1000) / 10 : 0;
  return (
    <section className="progress-section">
      <div className="section-heading">
        <div>
          {t.footprint && <p className="eyebrow">{t.footprint}</p>}
          <h2>{t.met}</h2>
        </div>
        <div className="progress-total">
          <strong>{totalRead}</strong>
          <span> / {total}</span>
        </div>
      </div>
      <div
        className="progress-track"
        role="progressbar"
        aria-label={locale === "zh" ? "阅读进度" : "Reading progress"}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={totalRead}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <div className="progress-meta">
        <span>
          {percent}% {t.held}
        </span>
        <span>
          {syncState === "synced"
            ? t.cloudSynced
            : syncState === "empty"
              ? locale === "zh" ? "暂无阅读足迹" : "No reading history yet"
            : syncState === "syncing"
              ? t.cloudSyncing
              : syncState === "waiting"
                ? t.cloudWaiting
                : t.cloudLocal}
        </span>
      </div>
      {t.progressScope && <p className="progress-scope">{t.progressScope}</p>}
      <div className="type-progress-grid">
        {progressGroups.map((group) => (
          <div className="type-progress" key={group.key}>
            <div className="type-progress-label">
              <span className={`type-dot type-dot-${group.key}`} />
              <span>{group.label}</span>
              <span className="type-count">
                {group.read} / {group.total}
              </span>
            </div>
            <div className="type-track">
              <span style={{ width: `${group.total ? (group.read / group.total) * 100 : 0}%` }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
