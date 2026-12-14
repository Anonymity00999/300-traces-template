export type ContributionInput = {
  kind?: "film";
  date: string;
  url: string;
  title: string;
  excerpt: string;
  name: string;
  participantKey?: string;
};
export type PublicContribution = Omit<ContributionInput, "participantKey"> & {
  id: string;
  revision: number;
  createdAt: string;
  titleEn?: string;
  excerptEn?: string;
};
export const CONTRIBUTION_DATES = Array.from({ length: 7 }, (_, i) => `2026-03-${16 + i}`);
export class ContributionError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
function field(value: unknown, limit: number) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > limit) throw new ContributionError(400, "invalid_fields");
  return value.trim();
}
export function contributionInput(value: Record<string, unknown>): ContributionInput {
  const participantKey =
    typeof value.participantKey === "string" && /^[A-Za-z0-9_-]{16,80}$/.test(value.participantKey)
      ? value.participantKey
      : undefined;
  const common = {
    title: field(value.title, 160),
    excerpt: field(value.excerpt, 500),
    name: field(value.name, 50),
    ...(participantKey ? { participantKey } : {}),
  };
  // Film notes are written after the invitation, not tied to a day in March.
  if (value.kind === "film") {
    if (!common.title || field(value.date, 10) || field(value.url, 2048))
      throw new ContributionError(400, "invalid_fields");
    return { ...common, kind: "film", date: "", url: "" };
  }
  if (value.kind !== undefined) throw new ContributionError(400, "invalid_fields");
  const date = field(value.date, 10);
  if (!CONTRIBUTION_DATES.includes(date)) throw new ContributionError(400, "invalid_date");
  let parsed: URL;
  try {
    parsed = new URL(field(value.url, 2048));
  } catch {
    throw new ContributionError(400, "invalid_url");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !/^https?:$/.test(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    !host.includes(".") ||
    /[\[\]:]/.test(host) ||
    /^\d+(\.\d+){3}$/.test(host) ||
    /(?:^|\.)(localhost|local|internal|invalid)$/.test(host) ||
    (parsed.port && !["80", "443"].includes(parsed.port))
  )
    throw new ContributionError(400, "invalid_url");
  return { ...common, date, url: parsed.href };
}
export function contributionName(name: string, locale: "zh" | "en") {
  if (locale === "en") return name ? `Contributed by ${name}` : "Contributed by a villager";
  return name ? `${name.startsWith("村民") ? name : `村民 ${name}`} 投稿` : "一位村民投稿";
}
export function contributionTitle(item: PublicContribution, locale: "zh" | "en") {
  return (
    (locale === "en" && item.titleEn) ||
    item.title ||
    contributionSourceHost(item.url) ||
    (locale === "zh" ? "外部链接" : "External link")
  );
}
export function contributionSourceHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
export function contributionDateFromLocation(search: string) {
  const day = new URLSearchParams(search).get("day");
  return day && CONTRIBUTION_DATES.includes(day) ? day : null;
}

export function publicationPath(item: Pick<PublicContribution, "id" | "revision" | "date" | "kind">) {
  const publication = encodeURIComponent(item.id + "-" + item.revision);
  return item.kind === "film"
    ? `/?publication=${publication}#film-notes`
    : `/?day=${item.date}&publication=${publication}#week-contributions`;
}

export function visibleContribution(value: PublicContribution) {
  if (!value?.id) return false;
  if (value.kind === "film")
    return typeof value.title === "string" && Boolean(value.title.trim()) && !value.url && !value.date;
  if (value.kind !== undefined || !CONTRIBUTION_DATES.includes(value.date)) return false;
  try {
    return /^https?:$/.test(new URL(value.url).protocol);
  } catch {
    return false;
  }
}
