import type { PeriodAudio } from "./data/period-audio";
import { visibleSourceLabel } from "./media";

/** Required attribution is public and reachable, but not repeated in the reading flow. */
export function MediaCredits({ entry, locale }: { entry: PeriodAudio; locale: "zh" | "en" }) {
  if (!entry.license || !entry.licenseUrl) return null;
  const title = locale === "zh" ? entry.titleZh : entry.titleEn;
  return <details className="media-credits">
    <summary aria-label={`${locale === "zh" ? "来源" : "Credits"}: ${title}`}>{locale === "zh" ? "来源" : "Credits"}</summary>
    <div>
      <span>{entry.creator || visibleSourceLabel(entry.sourceLabel)}</span>
      <a href={entry.sourceUrl} target="_blank" rel="noreferrer">{title} ↗</a>
      <a className="sound-license" href={entry.licenseUrl} target="_blank" rel="noreferrer">{entry.license}</a>
      {entry.adaptation && <span>{locale === "zh" ? entry.adaptation.zh : entry.adaptation.en}</span>}
    </div>
  </details>;
}
