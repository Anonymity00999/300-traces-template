import { ARCHIVE_CONFIG } from "./data/archive-config.ts";
import type { Trace } from "./data/trace-types";
import { traceId, traceIsRead } from "./reading-logic.ts";

// One arc across the seven tabs, from morning mist through amber to blue hour.
// Each translucent wash has a dark counterpart for the selected tab and water.
const light = [
  ["#91bdce66", "#254554"],
  ["#89c2b466", "#234b48"],
  ["#c2c58870", "#414c36"],
  ["#ffcf806e", "#604723"],
  ["#e8a47e63", "#69402f"],
  ["#d395ac59", "#543946"],
  ["#8e9ecb66", "#353f60"],
] as const;

export function dayLight(date: string) {
  const index = ARCHIVE_CONFIG.period.dates.findIndex((day) => day === date);
  const position = light[index] ? index : 0;
  const [wash, ink] = light[position];
  return {
    "--day-wash": wash,
    "--day-ink": ink,
    "--day-axis": `${((position + 0.5) * 100 / light.length).toFixed(2)}%`,
  };
}

// Resolve legacy aliases in the same way as exports. Only the combined depth
// reaches the surface. A logarithmic curve keeps the first few openings visible.
export function riverDepth(traces: readonly Trace[], read: ReadonlySet<string>) {
  const opened = new Set<string>();
  for (const trace of traces) {
    if (traceIsRead(read, trace)) opened.add(traceId(trace));
  }
  return Math.min(1, Math.log1p(opened.size) / Math.log1p(ARCHIVE_CONFIG.targetCount));
}
