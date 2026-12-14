import { full, type LocalOpenings, type Meter } from "./completion";
import { CompletionScene, useMilestones } from "./completion-scene";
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
import {
  SCRATCH_FILMS_ENABLED,
  SCRATCH_FILMS,
  openedScratchFilms,
} from "./data/scratch-films";
function ReplayMark({ final = false }: { final?: boolean }) {
  return (
    <svg
      className="completion-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.5 8.5a9.2 9.2 0 1 1-3.3-4.1L20.5 8.5m0-5v5h-5" />
      {final ? (
        <path
          d="M12 6.4Q12.7 11.3 17.6 12Q12.7 12.7 12 17.6Q11.3 12.7 6.4 12Q11.3 11.3 12 6.4"
          fill="currentColor"
          stroke="none"
        />
      ) : (
        <path d="m8.2 12 2.5 2.6 5.1-5.2" />
      )}
    </svg>
  );
}

export function ReadingSummary({
  t,
  locale,
  allTraces,
  publicEventEntries,
  relatedLinks,
  readSet,
  syncState,
  localOpenings,
  cinemaMode,
}: {
  t: PageCopy;
  locale: Locale;
  allTraces: Trace[];
  publicEventEntries: PeriodEvent[];
  relatedLinks: RelatedLink[];
  readSet: Set<string>;
  syncState: SyncState;
  localOpenings: LocalOpenings;
  cinemaMode: boolean;
}) {
  const hasFilm = Boolean(
    filmForLocale(locale, vimeoUrl, bilibiliVideoUrl).sourceUrl,
  );
  const filmTotal =
    Number(hasFilm) + (SCRATCH_FILMS_ENABLED ? SCRATCH_FILMS.length : 0);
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
      read: items.filter((item) => readSet.has(readableKey(key, item.id)))
        .length,
    };
  }
  const progressGroups: Meter[] = [
    ...(["idea", "article", "answer"] as const).map((key) => ({
      key,
      label: typeLabel(key, t),
      ...counts[key],
    })),
    count("image", t.labelImage, approvedImages),
    count("event", t.labelEvent, publicEventEntries),
    count("audio", t.labelAudio, approvedAudio),
    ...(filmTotal
      ? [
          {
            key: "film" as const,
            label: t.labelFilm,
            total: filmTotal,
            read: filmRead,
          },
        ]
      : []),
    count("link", t.labelLink, relatedLinks),
  ];
  const total = progressGroups.reduce((n, item) => n + item.total, 0);
  const totalRead = progressGroups.reduce((n, item) => n + item.read, 0);

  const percent = total ? Math.round((totalRead / total) * 1000) / 10 : 0;
  const { current, replay, dismiss } = useMilestones(
    progressGroups,
    localOpenings,
  );
  const finished = full({ read: totalRead, total });
  const zh = locale === "zh";
  const replayLabel = (name: string) =>
    zh ? `重看「${name}」完成动画` : `Replay celebration for ${name}`;
  return (
    <section className="progress-section">
      <CompletionScene
        current={current}
        groups={progressGroups}
        total={total}
        locale={locale}
        blocked={cinemaMode}
        dismiss={dismiss}
      />
      <div className="section-heading">
        <div>
          {t.footprint && <p className="eyebrow">{t.footprint}</p>}
          <h2>{t.met}</h2>
        </div>
        <div className={finished ? "progress-total is-full" : "progress-total"}>
          {finished && (
            <button
              type="button"
              className="completion-replay"
              data-replay="all"
              aria-label={replayLabel(zh ? "全部足迹" : "all categories")}
              onClick={() => replay("all")}
            >
              <ReplayMark final />
            </button>
          )}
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
              ? locale === "zh"
                ? "暂无阅读足迹"
                : "No reading history yet"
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
          <div className="type-progress" data-group={group.key} key={group.key}>
            {full(group) && (
              <button
                type="button"
                className="completion-replay"
                data-replay={group.key}
                aria-label={replayLabel(group.label)}
                title={replayLabel(group.label)}
                onClick={() => replay(group.key)}
              />
            )}
            <div className="type-progress-label">
              {full(group) ? (
                <ReplayMark />
              ) : (
                <span className={`type-dot type-dot-${group.key}`} />
              )}
              <span>{group.label}</span>
              <span className="type-count">
                {group.read} / {group.total}
              </span>
            </div>
            <div className="type-track">
              <span
                style={{
                  width: `${group.total ? (group.read / group.total) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
