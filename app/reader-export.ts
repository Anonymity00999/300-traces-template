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

async function collectWitnesses(userCode: string) {
  const local = ownLocalWitnesses(localSubmissionHistory(), userCode);
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of local) byId.set(item.id, item);
  let remoteComplete = false;
  try {
    const response = await archiveRequest("/api/participant-export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key: userCode }),
    });
    const result = await response.json();
    if (response.ok && Array.isArray(result?.records)) {
      for (const item of result.records) {
        if (typeof item?.id === "string") byId.set(item.id, item);
      }
      remoteComplete = true;
    }
  } catch {
    /* A failed cloud request must not prevent a local export. */
  }
  const witnesses = [...byId.values()].sort((a, b) =>
    String(a.createdAt || "").localeCompare(String(b.createdAt || "")),
  );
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
      .filter((item) => images.has(item.id))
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
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function downloadHistoryBackup(input: ReaderExportInput) {
  const name = `300-traces-history-${new Date().toISOString().slice(0, 10)}.json`;
  downloadTextFile(JSON.stringify(historyBackup(input)), name, "application/json;charset=utf-8");
}

export async function downloadPersonalData(input: ReaderExportInput, format: ExportFormat) {
  const userCode = input.passport || localRead(PASSPORT_KEY) || "";
  const { witnesses, remoteComplete } = await collectWitnesses(userCode);
  const materials = encounteredMaterials(input, window.location.href);
  const payload = personalExport(userCode, materials, input.readingTime, witnesses);
  // Keep the original four categories and all readable formats. JSON can
  // additionally distinguish actively opened photos from timeline draws.
  const images = new Set(input.periodImageReadIds);
  const archive =
    format === "json"
      ? {
          ...payload,
          browsingData: [
            ...payload.browsingData.map((item) => {
              if (item.kind === "image" && typeof item.id === "string")
                return { ...item, opened: input.readSet.has(readableKey("image", item.id)), seen: true };
              if (item.kind === "film" && input.scratchResetAt)
                return { ...item, scratchResetAt: input.scratchResetAt };
              return item;
            }),
            ...approvedImages
              .filter(({ id }) => !images.has(id) && input.readSet.has(readableKey("image", id)))
              .map(({ id }) => ({ kind: "image", id, opened: true, seen: false })),
          ],
        }
      : payload;
  const file = personalExportFile(
    format,
    archive,
    input.locale,
    {
      total: input.readIds.length,
      images: input.periodImageReadIds.length,
      articles: input.periodArticleReadIds.length,
    },
    input.t.personalExportEmpty,
    remoteComplete ? "" : input.t.personalExportIncomplete,
  );
  const name = `300-traces-my-traces-${new Date().toISOString().slice(0, 10)}`;
  downloadTextFile(file.content, `${name}.${format}`, file.mime);
  return remoteComplete;
}
