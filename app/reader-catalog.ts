import { PERIOD_IMAGES } from "./data/period-images";
import { MAIN_BILIBILI_URL, MAIN_VIMEO_URL } from "./data/film-entrance";
import { safeVimeoUrl, safeBilibiliVideoUrl } from "./media";
import { PERIOD_AUDIO } from "./data/period-audio";
import { normalizeRelatedLinks, type RelatedLink } from "./data/site-settings";
export type ReadableKind = "trace" | "image" | "event" | "audio" | "link" | "film" | "guestbook";
export function readableKey(kind: ReadableKind, id: string) {
  return `${kind}-${id}`;
}
export const vimeoUrl = safeVimeoUrl(MAIN_VIMEO_URL);
export const zhihuVideoUrl = "";
export const bilibiliVideoUrl = safeBilibiliVideoUrl(MAIN_BILIBILI_URL);
export const approvedImages = PERIOD_IMAGES.filter((image) => image.status === "approved");
export const approvedAudio = PERIOD_AUDIO.filter((entry) => entry.status === "approved");
export function publicLinks(links?: RelatedLink[]) {
  return normalizeRelatedLinks(links)
    .map((link) => {
      if (link.id === "sooon-official")
        return { ...link, activityId: "sooon-ai", activityRole: "activity" as const };
      if (link.id === "sooon-introduction" || link.id === "sooon-exploration-guide")
        return { ...link, activityId: "sooon-ai", activityRole: "related" as const };
      return link;
    })
    .filter((link) => link.enabled !== false);
}
