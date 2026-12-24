import { isPlaybackFlag, playedThrough } from "./media-end";
import { PROJECT_SOURCE } from "./project-contact";
import { ACTIVITY_LABELS, ownActivities, recordActivity } from "./reader-activity";
import { instructionActivities } from "./instruction-records";
import { historyBackup } from "./history-import";
import { archiveRequest } from "./archive-service";
import type { Trace } from "./data/trace-types";
import type { PeriodEvent } from "./data/period-events";
import { RETIRED_EVENTS } from "./data/retired-events";
import type { RelatedLink } from "./data/site-settings";
import { openedScratchFilms, scratchFilmSources } from "./data/scratch-films";
import { periodAudioUrl } from "./media";
import type { CopyLocale, PageCopy } from "./page-copy";
import {
  ownLocalWitnesses,
  mainFilmTitle,
  safeWitness,
  personalExport,
  personalExportFile,
  type ExportFormat,
  type OpeningTimes,
} from "./participant-data";
import { approvedAudio, approvedImages, readableKey } from "./reader-catalog";
import { localRead, localSubmissionHistory, PASSPORT_KEY } from "./reader-storage";
import { traceId, traceIsRead } from "./reading-logic";

export type ReaderExportInput = {
  locale: CopyLocale;
  t: PageCopy;
  filmUrl: string;
  passport: string;
  allTraces: readonly Trace[];
  readSet: ReadonlySet<string>;
  readIds: readonly string[];
  readingTime: OpeningTimes;
  scratchResetAt?: string;
  periodImageReadIds: readonly string[];
  periodArticleReadIds: readonly string[];
  relatedLinks: readonly RelatedLink[];
  publicEventEntries: readonly PeriodEvent[];
};

// Short-lived, in-memory reuse across formats. A new pass or submission
// always starts a separate request. Failures are never cached.
type Remote = { records: Record<string, string>[]; complete: boolean };
let recent: { key: string; userCode: string; expires: number; request: Promise<Remote> } | undefined;
type VerifiedReceipt = { id: string; revision: number; status: string };
// Only the last verified window (at most five opaque IDs) is needed. Do not
// persist a second copy of the pass, a private draft or any receipt history.
let lastChecked = new Map<string, number>();
export function reconcileContributionExport(userCode: string, items: readonly VerifiedReceipt[]) {
  const before = lastChecked;
  lastChecked = new Map(items.map(item => [item.id, item.revision]));
  const cached = recent;
  if (!cached || cached.userCode !== userCode) return;
  // A published edit can keep its status while changing revision and text.
  if (items.some(item => before.has(item.id) && before.get(item.id) !== item.revision)) {
    recent = undefined;
    return;
  }
  // The first check may postdate the export. Compare against that snapshot
  // too, including a submission made from a different device on this pass.
  void cached.request.then(result => {
    if (recent === cached && items.some(item =>
      result.records.find(record => record.id === item.id)?.status !== item.status))
      recent = undefined;
  }, () => {});
}

function loadWitnesses(userCode: string, includeEarlier: boolean, revision: string) {
  const key = JSON.stringify([userCode, includeEarlier, revision]);
  if (recent?.key === key && recent.expires > Date.now()) return recent.request;
  const request = (async (): Promise<Remote> => {
    const response = await archiveRequest("/api/participant-export", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: userCode, ...(includeEarlier ? { includeEarlier: true } : {}) }),
    });
    if (!response.ok) throw Error("unavailable");
    const result = await response.json();
    if (!Array.isArray(result?.records)) throw Error("unavailable");
    const records = result.records.filter((item: Record<string, unknown>) => typeof item?.id === "string"
      && item.recordKind !== "feedback" && item.recordKind !== "guestbook"
      && (item.participantKey === undefined || item.participantKey === userCode)).map(safeWitness);
    return { records, complete: result.complete !== false };
  })();
  recent = { key, userCode, request, expires: Date.now() + 60000 };
  const forget = () => { if (recent?.request === request) recent = undefined; };
  void request.then(result => { if (!result.complete) forget(); }, forget);
  window.setTimeout(forget, 60000);
  return request;
}

async function collectWitnesses(userCode: string, includeEarlier: boolean) {
  const local = ownLocalWitnesses(localSubmissionHistory(), userCode);
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of local) byId.set(item.id, item);
  let remoteComplete = false;
  if (userCode && navigator.onLine) try {
    const result = await loadWitnesses(userCode, includeEarlier, local.map(x => x.id).join(","));
    for (const item of result.records) byId.set(item.id, { ...byId.get(item.id), ...item });
    remoteComplete = result.complete;
  } catch {
    // A missing cloud copy must never prevent a local download.
  }
  const witnesses = [...byId.values()].sort((a,b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  return { witnesses, remoteComplete };
}

// Build the same ordered, public fields for every format without copying
// entire source records (including excerpts and other participants' metadata).
export function encounteredMaterials(input: ReaderExportInput, base: string) {
  const { allTraces, readSet, periodImageReadIds, periodArticleReadIds, publicEventEntries, relatedLinks } =
    input;
  const images = new Set(periodImageReadIds);
  const articles = new Set(periodArticleReadIds);
  const events = [...publicEventEntries, ...RETIRED_EVENTS];
  const film = input.filmUrl;

  function absolute(value?: string) {
    if (!value) return "";
    try {
      return new URL(value, base).href;
    } catch {
      return value;
    }
  }
  function traceFields(trace: Trace) {
    return {
      id: traceId(trace),
      titleZh: trace.title,
      titleEn: trace.titleEn || "",
      sourceUrl: absolute(trace.sourceUrl),
    };
  }

  return [
    ...allTraces
      .filter((trace) => traceIsRead(readSet, trace))
      .map((trace) => ({ kind: "trace", type: trace.type, ...traceFields(trace) })),
    ...allTraces
      .filter((trace) => articles.has(traceId(trace)))
      .map((trace) => ({ kind: "period-article", ...traceFields(trace) })),
    ...approvedImages
      .filter((item) => images.has(item.id) || readSet.has(readableKey("image", item.id)))
      .map((item) => ({
        kind: "image",
        id: item.id,
        titleZh: item.caption,
        titleEn: item.captionEn || "",
        sourceUrl: absolute(item.sourceUrl),
        imageUrl: absolute(item.imageUrl),
      })),
    ...events
      .filter((item) => readSet.has(readableKey("event", item.id)))
      .map((item) => ({
        kind: "event",
        id: item.id,
        titleZh: item.titleZh,
        titleEn: item.titleEn,
        sourceUrl: absolute(item.sourceUrl),
      })),
    ...approvedAudio
      .filter((item) => readSet.has(readableKey("audio", item.id)))
      .map((item) => ({
        kind: "audio",
        id: item.id,
        titleZh: item.titleZh,
        titleEn: item.titleEn,
        sourceUrl: absolute(item.sourceUrl),
        playbackUrl: absolute(periodAudioUrl(item)),
        downloadUrl: absolute(item.downloadUrl),
      })),
    ...relatedLinks
      .filter((item) => readSet.has(readableKey("link", item.id)))
      .map((item) => ({
        kind: "link",
        id: item.id,
        titleZh: item.titleZh,
        titleEn: item.titleEn,
        sourceUrl: absolute(item.url),
      })),
    ...(film && readSet.has(readableKey("film", "main"))
      ? [
          {
            kind: "film",
            id: "main",
            sourceUrl: absolute(film),
          },
        ]
      : []),
    ...openedScratchFilms(readSet).map((scratch) => ({
      kind: "film",
      id: scratch.id,
      titleZh: scratch.titleZh,
      titleEn: scratch.titleEn,
      sourceUrl: absolute(scratchFilmSources(scratch, input.locale)[0]?.sourceUrl),
    })),
  ];
}

function downloadTextFile(value: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.appendChild(link);
    try { link.click(); } finally { link.remove(); }
  } finally {
    // A web view can hand the download off to a separate viewer asynchronously.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export function downloadHistoryBackup(input: ReaderExportInput) {
  const name = `300-traces-history-${new Date().toISOString().slice(0, 10)}.json`;
  downloadTextFile(JSON.stringify({ ...historyBackup(input), source: PROJECT_SOURCE }), name, "application/json;charset=utf-8");
  recordActivity({ kind: "backup" }, input.passport);
}

export async function downloadPersonalData(input: ReaderExportInput, format: ExportFormat, includeEarlier = false) {
  const userCode = input.passport || localRead(PASSPORT_KEY) || "";
  const { witnesses, remoteComplete } = await collectWitnesses(userCode, includeEarlier);
  const materials = encounteredMaterials(input, window.location.href);
  const payload = personalExport(userCode, materials, input.readingTime, witnesses);
  const images = new Set(input.periodImageReadIds);
  const titles = new Map(materials.map(item => [
    (item.kind === "period-article" ? "trace" : item.kind) + "-" + item.id,
    "titleZh" in item ? (input.locale === "zh" ? item.titleZh : item.titleEn || item.titleZh) : "",
  ]));
  titles.set("film-main", mainFilmTitle[input.locale]);
  function activityTitle(kind: string, id?: string) {
    if (!id) return;
    if (kind.startsWith("film") || kind === "scratch-open" || (kind === "captions" && id === "main"))
      return titles.get("film-" + id);
    if (kind.startsWith("audio-") || kind === "captions") return titles.get("audio-" + id);
    return titles.get(id);
  }
  const activities = [
    ...ownActivities(userCode),
    ...instructionActivities(userCode, input.locale),
  ].map(item => ({
    ...item,
    action: ACTIVITY_LABELS[item.kind][input.locale === "zh" ? 0 : 1],
    title: item.title || activityTitle(item.kind, item.id) || undefined,
  })).sort((a,b) => (a.at || "").localeCompare(b.at || ""));
  const archive = {
    ...payload,
    browsingData: payload.browsingData.map(item => {
      if (item.kind === "image" && typeof item.id === "string")
        return { ...item, opened: input.readSet.has(readableKey("image", item.id)), seen: images.has(item.id) };
      if (item.kind === "film" || item.kind === "audio") return {
        ...item,
        ...(item.kind === "film" && input.scratchResetAt ? {scratchResetAt: input.scratchResetAt} : {}),
        ...(playedThrough(input.readSet, item.kind + "-" + item.id) ? {playedThrough: true} : {}),
      };
      return item;
    }),
    activities,
    ...(remoteComplete ? {} : { incomplete: true }),
    source: PROJECT_SOURCE,
  };
  const file = personalExportFile(
    format,
    archive,
    input.locale,
    {
      total: input.readIds.filter((id) => !isPlaybackFlag(id)).length,
      images: input.periodImageReadIds.length,
      articles: input.periodArticleReadIds.length,
    },
    input.t.personalExportEmpty,
    remoteComplete ? "" : input.t.personalExportIncomplete,
  );
  const name = `300-traces-my-traces-${new Date().toISOString().slice(0, 10)}`;
  downloadTextFile(file.content, `${name}.${format}`, file.mime);
  recordActivity({ kind: "export", status: format }, userCode);
  return remoteComplete;
}
