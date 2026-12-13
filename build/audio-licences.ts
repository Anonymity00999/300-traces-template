import { PERIOD_AUDIO } from "../app/data/period-audio.ts";

export const licenceFile = "project-materials/audio-licences.txt";

// Build this document from the catalogue so licences follow changes to published recordings.
export function audioLicences() {
  const entries = PERIOD_AUDIO
    .filter(entry => entry.status === "approved" && entry.license && entry.licenseUrl)
    .map(entry => [
      entry.titleZh,
      entry.titleEn,
      entry.creator || entry.sourceLabel,
      entry.sourceUrl,
      entry.license,
      entry.licenseUrl,
      entry.adaptation?.zh,
      entry.adaptation?.en,
    ].filter(Boolean).join("\n"));

  return ["300条痕迹 · 音频许可 / 300 Traces · Audio licences", ...entries].join("\n\n") + "\n";
}
