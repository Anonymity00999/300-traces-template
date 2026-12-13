import { approvedAudio } from "./reader-catalog";

const recordings = approvedAudio.filter(entry => entry.license && entry.licenseUrl);

// Keep attribution available even when the listener has moved to a different day.
export function MediaCredits({ locale }: { locale: "zh" | "en" }) {
  if (!recordings.length) return null;
  const zh = locale === "zh";
  return (
    <details className="media-credits">
      <summary>{zh ? "署名" : "Credits"}</summary>
      <ul>
        {recordings.map(entry => (
          <li key={entry.id}>
            <a href={entry.sourceUrl} target="_blank" rel="noreferrer">
              {zh ? entry.titleZh : entry.titleEn} ↗
            </a>
            <span>{entry.creator || entry.sourceLabel}</span>
            <a className="sound-license" href={entry.licenseUrl} target="_blank" rel="noreferrer">
              {entry.license}
            </a>
            {entry.adaptation && <span>{entry.adaptation[locale]}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
