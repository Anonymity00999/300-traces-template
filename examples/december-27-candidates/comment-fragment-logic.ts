// Historical playback only. The user's local clock never leaves the browser.
export const WINDOW_MINUTES = 120;
export const PLAYBACK_MS = 6500;
export const VISIBLE_LIMIT = 3;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ASSET_VERSION = /[a-f0-9]{12,64}/;
export const SENSORY_TAGS = ["sound", "scent", "warmth", "coolness", "light", "neutral"] as const;
export type SensoryTag = (typeof SENSORY_TAGS)[number];
export type PublicFragment = {
  id: string;
  date: string;
  time: string;
  author: string;
  text: string;
  sourceLabel: string;
  sourceUrl?: string;
  tag: SensoryTag;
  approved: true;
};
export type DailyPaper = { id: string; date: string; title: string; href: string; approved: true };
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
export function validDate(date: unknown): date is string {
  if (typeof date !== "string" || !ISO_DATE.test(date)) return false;
  const parsed = new Date(date + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}
export function minuteOfDay(time: unknown): number | undefined {
  if (typeof time !== "string") return;
  const parts = HH_MM.exec(time);
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : undefined;
}
export function localMinute(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
export function windowBounds(center: number): [number, number] {
  if (!Number.isInteger(center) || center < 0 || center >= 1440) throw new RangeError("Invalid local minute");
  return [Math.max(0, center - WINDOW_MINUTES), Math.min(1439, center + WINDOW_MINUTES)];
}
export function formatMinute(minute: number): string {
  return String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
}
function safeSourceUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1200) return;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch { /* render the source as plain text */ }
}
export function publicFragments(data: unknown, date: string): PublicFragment[] {
  if (!Array.isArray(data) || !validDate(date)) return [];
  const result: PublicFragment[] = [], seen = new Set<string>();
  for (const item of data) {
    if (!isObject(item) || item.approved !== true || item.date !== date ||
        !boundedString(item.id, 128) || seen.has(item.id) || minuteOfDay(item.time) === undefined ||
        !boundedString(item.author, 120) || !boundedString(item.text, 4000) ||
        !boundedString(item.sourceLabel, 240)) continue;
    seen.add(item.id);
    const tag = (SENSORY_TAGS as readonly unknown[]).includes(item.tag) ? item.tag as SensoryTag : "neutral";
    result.push({ id: item.id, date, time: item.time as string, author: item.author, text: item.text,
      sourceLabel: item.sourceLabel, sourceUrl: safeSourceUrl(item.sourceUrl), tag, approved: true });
  }
  return result;
}
export function selectWindow(fragments: readonly PublicFragment[], date: string, center: number): PublicFragment[] {
  if (!validDate(date)) return [];
  const [lower, upper] = windowBounds(center);
  // JS sorting is stable: same-minute entries retain original archive order.
  return publicFragments(fragments, date).filter(item => {
    const minute = minuteOfDay(item.time)!;
    return lower <= minute && minute <= upper;
  }).sort((a,b) => minuteOfDay(a.time)! - minuteOfDay(b.time)!);
}
/** Only immutable, same-origin, preapproved static assets for the selected historical day. */
export function approvedFragmentAsset(date: string, manifest: Readonly<Record<string, unknown>>): string | undefined {
  if (!validDate(date)) return;
  const path = manifest[date];
  if (typeof path !== "string") return;
  const expected = new RegExp("^/comment-fragments/" + date + "-" + ASSET_VERSION.source + "\\.json$");
  return expected.test(path) ? path : undefined;
}
export function chooseDailyPaper(data: unknown, date: string, random: number): DailyPaper | undefined {
  if (!Array.isArray(data) || !validDate(date) || !Number.isFinite(random)) return;
  const candidates: DailyPaper[] = [];
  const ids = new Set<string>();
  for (const row of data) {
    if (!isObject(row) || row.approved !== true || row.date !== date || !boundedString(row.id, 128) ||
        ids.has(row.id) || !boundedString(row.title, 200) || typeof row.href !== "string") continue;
    // Same-day immutable local file, never an arbitrary external or javascript: URL.
    const pattern = new RegExp("^/daily-paper/" + date + "-[a-z0-9-]{1,60}-" + ASSET_VERSION.source + "\\.(html|pdf)$");
    if (!pattern.test(row.href)) continue;
    ids.add(row.id);
    candidates.push({ id: row.id, date, title: row.title, href: row.href, approved: true });
  }
  if (!candidates.length) return;
  // Caller provides one local draw. No tracking, network or global RNG side effect here.
  return candidates[Math.min(candidates.length - 1, Math.floor(Math.max(0, random) * candidates.length))];
}
type ReadStatic = (href: string) => Promise<unknown>;
/** One shared request per file in this JS session, including concurrent callers.
 * Failure is not retried automatically. A user-initiated retry may use retry=true. */
export function makeStaticFragmentReader(load: ReadStatic) {
  const cache = new Map<string, Promise<PublicFragment[]>>();
  return (date: string, path: string | undefined, retry = false) => {
    const valid = path && approvedFragmentAsset(date, { [date]: path });
    if (!valid) return Promise.resolve([]);
    if (retry) cache.delete(valid);
    if (!cache.has(valid)) {
      const pending = Promise.resolve().then(() => load(valid)).then(data => publicFragments(data, date));
      cache.set(valid, pending);
    }
    return cache.get(valid)!;
  };
}
