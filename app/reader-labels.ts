import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import type { Trace, TraceType } from "./data/trace-types";
export function formatPeriodDate(value: string, locale: Locale) {
  const [, month, day] = value.split("-");
  return locale === "zh" ? `${Number(month)}月${Number(day)}日` : `Mar ${Number(day)}`;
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
