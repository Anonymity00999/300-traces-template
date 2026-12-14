export type RelatedLinkKind = "work" | "community";

export type RelatedLink = {
  id: string;
  kind: RelatedLinkKind;
  /** Links with the same activity ID render as one activity with supporting links beneath it. */
  activityId?: string;
  activityRole?: "activity" | "related";
  titleZh: string;
  titleEn: string;
  url: string;
  noteZh?: string;
  noteEn?: string;
  enabled?: boolean;
};

export const MANAGED_CONTENT_IDS = [
  "period",
  "encounter",
  "participation",
  "recent",
  "secondary",
] as const;

export type ManagedContentId = (typeof MANAGED_CONTENT_IDS)[number];

export const DEFAULT_CONTENT_ORDER: ManagedContentId[] = [...MANAGED_CONTENT_IDS];

export function normalizeContentOrder(value: unknown): ManagedContentId[] {
  const requested = Array.isArray(value) ? value : [];
  const hasLegacyIds = requested.some((item) => typeof item === "string" && ["links", "offer", "media-offer", "guestbook", "participant-export", "materials", "media", "recent-media"].includes(item));
  const known = requested.flatMap((item): ManagedContentId[] => {
    if (typeof item !== "string") return [];
    if ((MANAGED_CONTENT_IDS as readonly string[]).includes(item)) return [item as ManagedContentId];
    if (["links", "participant-export", "materials", "media"].includes(item)) return ["secondary"];
    if (item === "recent-media") return ["recent"];
    if (["offer", "media-offer", "guestbook"].includes(item)) return ["participation"];
    return [];
  });
  if (hasLegacyIds) {
    const migrated = new Set(known);
    return [...DEFAULT_CONTENT_ORDER.filter((id) => migrated.has(id)), ...DEFAULT_CONTENT_ORDER.filter((id) => !migrated.has(id))];
  }
  return [...new Set([...known, ...DEFAULT_CONTENT_ORDER])];
}

// Match complete phrases, including the saved snapshot and current site settings.
// Reader contributions and custom edits outside these entries stay untouched.
const earlierLinkText = new Map([
  ["Molière · Shared viewing", "Molière · A community screening of the musical"],
  ["Earlier work · A community viewing, discussion and trace-making invitation.", "An earlier project where members of sooon village watched the musical together, discussed it and left traces of their experience."],
  ["The sixth village gathering · Let fruit bring a world", "Sixth village gathering · Let fruit bring a world into being"],
  ["Earlier work · A participatory work beginning with fruit, memory and drift.", "An earlier participatory artwork that began with a piece of fruit."],
  ["Watch a play, receive sooon.ai computing power · Esther's Morning Prayer on Zhihu", "Watch the musical and earn sooon.ai computing credits · Esther’s Morning Prayer on Zhihu"],
  ["Sixth village gathering service · Let fruit bring a world · Esther's Morning Prayer on Zhihu", "Sixth village gathering · Let fruit bring a world into being · Esther’s Morning Prayer on Zhihu"],
  ["sooon.ai · Official entrance", "sooon.ai · Official website"],
  ["The official entrance to sooon.ai.", "Visit sooon.ai."],
  ["sooon.ai · Unofficial exploration guide", "sooon.ai · An unofficial guide"],
  ["Materials mentioned in 9adgq’s article · Zhihu", "Resources from 9adgq’s article · 蹇渴 on Zhihu"],
  ["A list of materials mentioned in the author’s article.", "A list of the resources mentioned in the article."],
  ["The answerer’s long-running list of worthwhile things to see", "An ongoing collection of recommendations"],
  ["Curated through “A Reading Trace.”", "Curated by 一条阅读轨迹."],
  ["Zhihu answerer nell nell · App: Breakup Disconnection", "《分手断连》 (Going no contact after a break-up) · An app by nell nell"],
  ["The answerer’s Zhihu profile is the current entrance; the app title follows the supplied information.", "View nell nell’s profile on Zhihu."],
  ["sooon.ai music collection · Play it inside sooon.ai", "sooon.ai music collection · Listen on sooon.ai"],
  ["In sooon.ai: Radio · Switch playlist · Works. It can be played inside sooon.ai.", "In sooon.ai, go to Radio, select Switch playlist, then choose Works."],
  ["A complete theology answer collection.", "The full collection of answers to questions about theology."],
  ["Breakup Disconnection · App", "《分手断联》 (Going no contact after a break-up) · App"],
  ["A 28-day self-recovery journey.", "A 28-day programme to help you recover after a break-up."],
]);
function linkText(value: string) {
  return earlierLinkText.get(value) ?? value;
}

// Old cloud settings gave the app the preceding recommendation's Zhihu URL.
// Match both fields so a new destination or a custom label survives future edits.
function repairLegacyAppLink(link: RelatedLink): RelatedLink {
  if (link.id !== "zhihu-nell-nell-breakup-disconnection" ||
      link.url !== "https://www.zhihu.com/people/98-22-89-83-29") return link;

  return {
    ...link,
    url: "https://apps.apple.com/cn/app/%E5%88%86%E6%89%8B%E6%96%AD%E8%81%94-28%E5%A4%A9%E8%87%AA%E6%84%88%E6%97%85%E7%A8%8B/id6763101191",
    ...(link.activityId === "zhihu-nell-nell" && { activityId: "breakup-disconnection" }),
    ...(link.titleZh === "知乎答主 nell nell 的 App ·《分手断连》" && { titleZh: "《分手断联》App" }),
    ...(link.titleEn === "《分手断连》 (Going no contact after a break-up) · An app by nell nell" &&
      { titleEn: linkText("Breakup Disconnection · App") }),
    ...(link.noteZh === "当前以答主知乎主页作为入口；App 名称按你提供的资料标注。" && { noteZh: "28 天自愈旅程。" }),
    ...(link.noteEn === "View nell nell’s profile on Zhihu." && { noteEn: linkText("A 28-day self-recovery journey.") }),
  };
}

export function normalizeRelatedLinks(value: unknown): RelatedLink[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, 40).flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const source = item as Record<string, unknown>;
    const id = typeof source.id === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(source.id) ? source.id : `link-${index + 1}`;
    // Retired by the owner; also exclude it when old cloud settings are read.
    if (id === "zhihu-village-history-community") return [];
    if (seen.has(id)) return [];
    const url = typeof source.url === "string" ? source.url.trim() : "";
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return [];
    } catch { return []; }
    const titleZh = typeof source.titleZh === "string" ? source.titleZh.trim().slice(0, 160) : "";
    const titleEn = typeof source.titleEn === "string" ? source.titleEn.trim().slice(0, 160) : "";
    const activityId = typeof source.activityId === "string" && /^[A-Za-z0-9_-]{1,60}$/.test(source.activityId) ? source.activityId : "";
    // The title already identifies each work or guide, including in older snapshots.
    const omitNote = ["zhihu-moliere-viewing", "zhihu-fruit-world", "sooon-introduction", "sooon-exploration-guide"].includes(id);
    if (!titleZh && !titleEn) return [];
    seen.add(id);
    return [repairLegacyAppLink({
      id,
      kind: source.kind === "community" ? "community" : "work",
      ...(activityId ? { activityId } : {}),
      ...(activityId && source.activityRole === "related" ? { activityRole: "related" as const } : activityId && source.activityRole === "activity" ? { activityRole: "activity" as const } : {}),
      titleZh: titleZh || titleEn,
      titleEn: linkText(titleEn) || titleZh,
      url,
      ...(!omitNote && typeof source.noteZh === "string" && source.noteZh.trim() ? { noteZh: source.noteZh.trim().slice(0, 240) } : {}),
      ...(!omitNote && typeof source.noteEn === "string" && source.noteEn.trim() ? { noteEn: linkText(source.noteEn.trim().slice(0, 240)) } : {}),
      enabled: source.enabled !== false,
    })];
  });
}
