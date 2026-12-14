import { useRef, useState, useEffect, useMemo } from "react";
import publicSnapshot from "./data/public-snapshot.json";
import type { RelatedLink } from "./data/site-settings";
import type { EditableCopy } from "./page-copy";
import {
  archiveRequest,
  archiveRequestWithEndpoint,
  resolveMediaPath,
  readCommunity,
  type CommunityTrace,
  type CommunityEvent,
} from "./archive-service";
import { initialTraceData as sourceTraces, type Trace } from "./data/traces";
import { PERIOD_EVENTS } from "./data/period-events";
import { useContributions } from "./contributions";
type SiteSettings = {
  zh?: EditableCopy;
  en?: EditableCopy;
  backgroundOpacity?: number;
  vimeoUrl?: string;
  zhihuVideoUrl?: string;
  bilibiliVideoUrl?: string;
  contentOrder?: string[];
  relatedLinks?: RelatedLink[];
};
function normalizedAuthor(author: string | undefined) {
  const value = author?.trim();
  return value && !["undefined", "null"].includes(value.toLowerCase()) ? value : undefined;
}
function asTrace(item: CommunityTrace, index: number, sourceCount: number): Trace {
  return {
    id: sourceCount + index + 1,
    sourceId: item.id,
    schemaVersion: item.schemaVersion,
    type: item.type ?? "article",
    title: item.title,
    excerpt: item.excerpt,
    sourceLabel: "新的参考",
    sourceUrl: item.url,
    createdAt: item.publishedAt,
    topics: ["2026.03.16–22"],
  };
}
export function useArchiveData() {
  const published = useContributions();
  const contributions = useMemo(() => published.filter(item => item.kind !== "film"), [published]);
  const filmNotes = useMemo(() => published.filter(item => item.kind === "film"), [published]);
  const contributionIds = useMemo(() => new Set(contributions.map((item) => item.id)), [contributions]);
  const [community, setCommunity] = useState<CommunityTrace[]>(() =>
    Array.isArray(publicSnapshot.traces) ? (publicSnapshot.traces as CommunityTrace[]) : [],
  );
  const [communityEvents, setCommunityEvents] = useState<CommunityEvent[]>([]);
  const [atmosphere, setAtmosphere] = useState<{ image: string | null; audio: string | null }>({
    image: null,
    audio: null,
  });
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(
    () => (publicSnapshot.settings as SiteSettings) || {},
  );
  const communityTag = useRef("");
  useEffect(() => {
    let live = true;
    const refreshCommunity = async () => {
      const result = await readCommunity(communityTag.current || undefined);
      if (!live || result.notModified || !result.payload) return;
      if (result.etag) communityTag.current = result.etag;
      const traces = new Map<string, CommunityTrace>();
      const events = new Map<string, CommunityEvent>();

      for (const item of Array.isArray(result.payload.traces) ? result.payload.traces : [])
        if (item?.url) traces.set(item.url, item);
      for (const item of Array.isArray(result.payload.events) ? result.payload.events : [])
        if (item?.id && item?.url && item?.date) events.set(item.id, item);

      setCommunity([...traces.values()]);
      setCommunityEvents([...events.values()]);
    };
    void refreshCommunity().catch(() => undefined);
    // Newly approved material may arrive with a short delay; the archive does
    // not need a chat-like poll. This keeps the public reader quiet by default.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshCommunity().catch(() => undefined);
    }, 120000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      archiveRequestWithEndpoint("/api/atmosphere")
        .then(({ response, endpoint }) =>
          response.ok
            ? response
                .json()
                .then(
                  (data) =>
                    data &&
                    live &&
                    setAtmosphere({
                      image: data.image ? resolveMediaPath(data.image, endpoint) : null,
                      audio: data.audio ? resolveMediaPath(data.audio, endpoint) : null,
                    }),
                )
            : undefined,
        )
        .catch(() => undefined),
      archiveRequest("/api/site-settings")
        .then((response) => (response.ok ? response.json() : undefined))
        .then((data) => {
          if (live && data)
            setSiteSettings((current) => ({
              ...current,
              ...data,
              zh: { ...current.zh, ...data.zh },
              en: { ...current.en, ...data.en },
            }));
        })
        .catch(() => undefined),
    ]);
    return () => {
      live = false;
    };
  }, []);
  const allTraces = useMemo(
    () =>
      [...sourceTraces, ...community.map((item, index) => asTrace(item, index, sourceTraces.length))].map(
        (trace) => ({ ...trace, author: normalizedAuthor(trace.author) }),
      ),
    [community, sourceTraces],
  );
  const riverAuthors = useMemo(
    () => [
      ...new Set(
        allTraces
          .map((trace) => trace.author?.trim())
          .filter(
            (author): author is string => Boolean(author) && author !== "undefined" && author !== "null",
          ),
      ),
    ],
    [allTraces],
  );
  const communityEventEntries = useMemo(
    () =>
      communityEvents.map((event) => ({
        id: event.id,
        date: event.date,
        category: "community" as const,
        titleZh: event.title,
        titleEn: event.title,
        excerptZh: event.excerpt,
        excerptEn: event.excerpt,
        sourceLabel: event.sourceLabel || "参与者投稿",
        sourceUrl: event.url,
        status: "confirmed" as const,
      })),
    [communityEvents],
  );
  const publicEventEntries = useMemo(() => {
    const entries = new Map(PERIOD_EVENTS.map((event) => [event.id, event]));
    communityEventEntries.forEach((event) => entries.set(event.id, event));
    contributions.forEach((item) =>
      entries.set(item.id, {
        id: item.id,
        date: item.date,
        category: "community",
        titleZh: item.title || new URL(item.url).hostname,
        titleEn: item.titleEn || item.title || new URL(item.url).hostname,
        excerptZh: item.excerpt,
        excerptEn: item.excerptEn || item.excerpt,
        sourceLabel: item.name,
        sourceUrl: item.url,
        status: "confirmed",
      }),
    );
    return [...entries.values()];
  }, [communityEventEntries, contributions]);
  return {
    allTraces,
    riverAuthors,
    publicEventEntries,
    contributions,
    filmNotes,
    contributionIds,
    atmosphere,
    siteSettings,
  };
}
