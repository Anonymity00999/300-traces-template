// Optional ordering for already approved, public records only.
// Never supply the private review corpus or a map of withheld IDs.
import { chooseDailyPaper, publicFragments, selectWindow, validDate } from "./comment-fragment-logic.ts";
import type { DailyPaper, PublicFragment } from "./comment-fragment-logic.ts";

export type Priority = "A" | "B" | "C";
export type Priorities = ReadonlyMap<string, Priority>;
type Draw = () => number;
function weight(id: string, priority: Priorities) {
  const tier = priority.get(id);
  return tier === "A" ? 4 : tier === "B" ? 2 : 1;
}

// Weighted selection without replacement. The last result can be excluded
// from first place in a new round, but still gets its turn in that round.
function order<T extends { id: string }>(
  items: readonly T[], priority: Priorities, draw: Draw, previous?: string,
): T[] {
  const remaining = [...items];
  const result: T[] = [];
  while (remaining.length) {
    const weights = remaining.map(item =>
      !result.length && remaining.length > 1 && item.id === previous ? 0 : weight(item.id, priority)
    );
    const u = remaining.length === 1 ? 0 : draw();
    if (!Number.isFinite(u) || u < 0 || u >= 1) throw new RangeError("Expected a local draw in [0, 1)");
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = Math.min(total - 1, Math.floor(u * total));
    const index = weights.findIndex(n => (cursor -= n) < 0);
    result.push(remaining.splice(index, 1)[0]);
  }
  return result;
}

// Only ties may change order. Earlier minutes stay earlier. Midnight never
// wraps into an adjacent historical day. Invalid centre times return nothing.
export function timedRound(
  data: unknown, date: string, centre: number, priority: Priorities, draw: Draw,
): PublicFragment[] {
  if (!Number.isInteger(centre) || centre < 0 || centre > 1439) return [];
  const rows = selectWindow(publicFragments(data, date), date, centre);
  const minutes = new Map<string, PublicFragment[]>();
  for (const row of rows) {
    if (!minutes.has(row.time)) minutes.set(row.time, []);
    minutes.get(row.time)!.push(row);
  }
  return [...minutes.values()].flatMap(group => order(group, priority, draw));
}

export function paperRound(
  data: unknown, date: string, priority: Priorities, draw: Draw, previous?: string,
): DailyPaper[] {
  if (!Array.isArray(data) || !validDate(date)) return [];
  const rows = new Map<string, DailyPaper>();
  const paths = new Set<string>();
  for (const value of data) {
    // Reuse the same-day, immutable-path validator and the public-field projection.
    const paper = chooseDailyPaper([value], date, 0);
    if (!paper || rows.has(paper.id) || paths.has(paper.href)) continue;
    rows.set(paper.id, paper);
    paths.add(paper.href);
  }
  return order([...rows.values()], priority, draw, previous);
}
