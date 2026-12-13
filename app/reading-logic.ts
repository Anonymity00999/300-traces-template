import type { Trace } from "./data/trace-types";
import type { OpeningTimes } from "./participant-data";

type OpenedItems = { ids: readonly string[]; readingTime: OpeningTimes; scratchResetAt?: string };

// Date-based draws rotate automatically, even when the visitor never reads
// anything. Include them in the next genuine save without causing a write.
export function needsProgressSave(local: OpenedItems, remote?: OpenedItems) {
  if (local.scratchResetAt && local.scratchResetAt > (remote?.scratchResetAt ?? "")) return true;
  const saved = new Set(remote?.ids);
  if (local.ids.some((id) => !saved.has(id))) return true;
  return Object.entries(local.readingTime).some(([id, times]) => {
    const other = remote?.readingTime[id];
    return !other || times.firstOpenedAt < other.firstOpenedAt || times.lastOpenedAt > other.lastOpenedAt;
  });
}

export function traceId(trace: Trace) { return trace.sourceId || String(trace.id); }
export function traceIsRead(read: ReadonlySet<string>, trace: Trace) {
  return [traceId(trace), String(trace.id)].some(id => read.has(id) || read.has(`trace-${id}`));
}

/** A displayed card is not a read article. Use a separate, session-only seen set. */
export function traceCandidates(traces: readonly Trace[], filter: "all" | Trace["type"], read: ReadonlySet<string>, current: string, seen: ReadonlySet<string>) {
  const filtered=traces.filter(trace=>filter==="all" || trace.type===filter);
  const others=filtered.filter(trace=>traceId(trace)!==current);
  const available=others.length ? others : filtered;
  const unread=available.filter(trace=>!traceIsRead(read,trace));
  const pool=unread.length ? unread : available;
  const fresh=pool.filter(trace=>!seen.has(traceId(trace)));
  return fresh.length ? fresh : pool;
}

/**
 * Resolve a draw against the id currently on screen, rather than the id that
 * happened to be current when the click handler was created. This matters for
 * quick consecutive taps: React may batch those taps before the card rerenders.
 */
export function nextTraceId(candidates: readonly Trace[], current: string, random: () => number = Math.random) {
  return nextDistinctId(candidates, current, traceId, random) ?? current;
}

/** Pick a new item using the id actually visible when the state update lands. */
export function nextDistinctId<T>(entries: readonly T[], current: string | null, identify: (entry: T) => string, random: () => number = Math.random) {
  if (!entries.length) return null;
  const index = Math.min(entries.length - 1, Math.max(0, Math.floor(random() * entries.length)));
  const chosen = entries[index];
  if (identify(chosen) !== current) return identify(chosen);
  return identify(entries.find((entry) => identify(entry) !== current) ?? chosen);
}

export type ImageDraw = { currentId: string | null; cycleIds: string[] };

/** Storage hydration and React effects may initialise twice before rendering. */
export function ensurePeriodImage(pool: readonly { id: string }[], seen: ReadonlySet<string>, previous: ImageDraw) {
  if (pool.some(image => image.id === previous.currentId) || (!pool.length && previous.currentId === null)) return previous;
  return periodImageSelection(pool, seen, previous);
}

/** Exclude the visible card before applying unread priority; finish a cycle
 * before repeating. Selection and cycle advance in the same React update. */
export function periodImageSelection(pool: readonly { id: string }[], seen: ReadonlySet<string>, previous: ImageDraw, random: () => number = Math.random): ImageDraw {
  const ids = [...new Set(pool.map(image => image.id))];
  if (!ids.length) return { currentId: null, cycleIds: [] };
  const available = ids.filter(id => id !== previous.currentId);
  if (!available.length) return { currentId: ids[0], cycleIds: ids };
  const cycle = new Set(previous.cycleIds.filter(id => ids.includes(id)));
  const remaining = available.filter(id => !cycle.has(id));
  const choices = remaining.length ? remaining : available;
  const unread = choices.filter(id => !seen.has(id));
  const candidates = unread.length ? unread : choices;
  const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(random() * candidates.length)));
  const currentId = candidates[index];
  return { currentId, cycleIds: remaining.length ? [...cycle, currentId] : [currentId] };
}

function shuffled<T>(values: readonly T[], random: ()=>number) {
  const result=[...values];
  for (let i=result.length-1;i>0;i--) {
    const j=Math.min(i,Math.max(0,Math.floor(random()*(i+1))));
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}

/** Fill from unseen, then other previous cards, then the current group if needed. */
export function periodSelection(pool: readonly Trace[], seen: ReadonlySet<string>, current: readonly string[], random: ()=>number=Math.random) {
  const previous=new Set(current);
  const fresh=pool.filter(trace=>!seen.has(traceId(trace)) && !previous.has(traceId(trace)));
  const others=pool.filter(trace=>seen.has(traceId(trace)) && !previous.has(traceId(trace)));
  const remaining=pool.filter(trace=>previous.has(traceId(trace)));
  return [...shuffled(fresh,random),...shuffled(others,random),...shuffled(remaining,random)].slice(0,3);
}

export function hasTraceExcerpt(excerpt?: string) {
  const value=excerpt?.trim();
  return Boolean(value && !/^(想法|文章|回答|idea|article|answer)$/i.test(value));
}

export type TraceTranslation = { traceId: string; title: string; excerpt: string };
export function translationFor(trace: Trace, translation: TraceTranslation | null) {
  return translation?.traceId===traceId(trace) ? translation : null;
}
