import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import type { Trace, TraceType } from "./data/trace-types";

export function initialReaderLocale(saved: string | null, openPassage = false): Locale {
  return !openPassage && saved === "en" ? "en" : "zh";
}

const sourceNamesEn = new Map([
  ["知乎", "Zhihu"],
  ["联合国日内瓦", "UN Geneva"],
  ["上海市文化和旅游局", "Shanghai Municipal Administration of Culture and Tourism"],
  ["国家发展改革委", "National Development and Reform Commission"],
  ["福建省人民政府", "Fujian Provincial People’s Government"],
  ["中国新闻网", "China News Service"],
  ["联合国反恐办公室", "UN Office of Counter-Terrorism"],
  ["联合国经济及社会理事会", "UN Economic and Social Council"],
]);

export function formatPeriodDate(value: string, locale: Locale) {
  const [, month, day] = value.split("-");
  return locale === "zh" ? `${Number(month)}月${Number(day)}日` : `${Number(day)} Mar`;
}
export function traceSourceLabel(source: string, locale: Locale) {
  return locale === "en" ? sourceNamesEn.get(source) ?? source : source;
}
export function traceDisplayTitle(trace: Trace, locale: Locale, title?: string) {
  const value = (title ?? (locale === "en" ? trace.titleEn || trace.title : trace.title)).trim();
  const placeholder = value === "想法" || value.toLowerCase() === "idea" || !value;
  if (trace.type === "idea" && placeholder && trace.author)
    return locale === "en" ? `Idea · ${trace.author}` : `想法 · ${trace.author}`;
  return value;
}

export function typeLabel(type: TraceType, text: PageCopy) {
  const labels = { idea: text.labelIdea, article: text.labelArticle, answer: text.labelAnswer };
  return labels[type];
}
