export type CaptionCue = { start: number; end: number; text: string };

function seconds(value: string) {
  const match = /^(\d{2,}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(value.trim());
  if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) return NaN;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
}

/** Treat subtitle contents as text, never HTML. Invalid cue blocks are ignored. */
export function parseSubtitles(source: string): CaptionCue[] {
  const cues: CaptionCue[] = [];
  for (const block of source.replace(/^\uFEFF/, "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.trim().split("\n");
    const index = lines.findIndex((line) => line.includes(" --> "));
    if (index < 0) continue;
    const [from, to] = lines[index].split(" --> ");
    const start = seconds(from), end = seconds(to.split(/\s/)[0]);
    const text = lines.slice(index + 1).join(" ").replace(/<[^>]*>/g, "").trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function captionAt<T extends { start: number; end: number }>(cues: readonly T[], time: number): T | undefined {
  if (!Number.isFinite(time) || time < 0) return;
  let low = 0, high = cues.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    if (cues[middle].start <= time) low = middle + 1;
    else high = middle - 1;
  }
  return high >= 0 && time < cues[high].end ? cues[high] : undefined;
}

export function captionTime(time: number) {
  const whole = Number.isFinite(time) ? Math.max(0, Math.floor(time)) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
