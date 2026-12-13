import { archiveRequest } from "./archive-service";
import type { Trace } from "./data/trace-types";
import type { PeriodEvent } from "./data/period-events";
import type { RelatedLink } from "./data/site-settings";
import { revealedScratchFilm } from "./data/scratch-films";
import { periodAudioUrl } from "./media";
import type { CopyLocale, PageCopy } from "./page-copy";
import {
  ownLocalWitnesses,
  personalExport,
  personalExportMarkdown,
  type OpeningTimes,
} from "./participant-data";
import {
  approvedAudio,
  approvedImages,
  bilibiliVideoUrl,
  readableKey,
  vimeoUrl,
  zhihuVideoUrl,
} from "./reader-catalog";
import { localRead, localSubmissionHistory, PASSPORT_KEY } from "./reader-storage";
import { traceId, traceIsRead } from "./reading-logic";

export type ReaderExportInput = {
  locale: CopyLocale;
  t: PageCopy;
  passport: string;
  allTraces: readonly Trace[];
  readSet: ReadonlySet<string>;
  readIds: readonly string[];
  readingTime: OpeningTimes;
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

// Build the same ordered, public fields for both downloads without copying
// entire source records (including excerpts and other participants' metadata).
export function encounteredMaterials(input: ReaderExportInput, base: string) {
  const {
    allTraces,
    readSet,
    periodImageReadIds,
    periodArticleReadIds,
    publicEventEntries,
    relatedLinks,
  } = input;
  const images = new Set(periodImageReadIds);
  const articles = new Set(periodArticleReadIds);
  const scratch = revealedScratchFilm(readSet);
  const film = vimeoUrl || zhihuVideoUrl || bilibiliVideoUrl;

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
    ...publicEventEntries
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
            vimeoUrl: absolute(vimeoUrl),
            bilibiliVideoUrl: absolute(bilibiliVideoUrl),
          },
        ]
      : []),
    ...(scratch
      ? [
          {
            kind: "film",
            id: scratch.id,
            titleZh: scratch.titleZh,
            titleEn: scratch.titleEn,
            sourceUrl: absolute(scratch.url),
          },
        ]
      : []),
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

export async function downloadPersonalData(input: ReaderExportInput) {
  const userCode = input.passport || localRead(PASSPORT_KEY) || "";
  const { witnesses, remoteComplete } = await collectWitnesses(userCode);
  const materials = encounteredMaterials(input, window.location.href);
  const payload = personalExport(userCode, materials, input.readingTime, witnesses);
  const markdown = personalExportMarkdown(
    payload,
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
  downloadTextFile(JSON.stringify(payload, null, 2), `${name}.json`, "application/json;charset=utf-8");
  downloadTextFile(markdown, `${name}.md`, "text/markdown;charset=utf-8");
  return remoteComplete;
}
