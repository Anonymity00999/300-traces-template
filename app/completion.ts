import type { Trace } from "./data/trace-types";
import type { ReadableKind } from "./reader-catalog";

export type Category =
  | Trace["type"]
  | Exclude<ReadableKind, "trace" | "guestbook">;
export type Milestone = Category | "all";
export type LocalOpenings = Partial<Record<Category, string>>;
export type Meter = {
  key: Category;
  read: number;
  total: number;
  label: string;
};
type Snapshot = { groups: Meter[]; openings: LocalOpenings };

export function full(meter: Pick<Meter, "total" | "read">) {
  return meter.total > 0 && meter.read === meter.total;
}

// Sync, imports and edits to the catalogue can move the same meters. Celebrate
// only a new opening by this reader in this tab, never a restored snapshot.
export function earned(before: Snapshot, after: Snapshot): Milestone[] {
  if (before.openings === after.openings) return [];
  const result: Milestone[] = [];
  for (const group of after.groups) {
    const key = group.key;
    if (
      !full(group) ||
      !after.openings[key] ||
      before.openings[key] === after.openings[key]
    )
      continue;
    const old = before.groups.find((meter) => meter.key === key);
    if (
      old &&
      group.read > old.read &&
      (group.total !== old.total || !full(old))
    )
      result.push(key);
  }
  if (
    result.length &&
    after.groups.every((group) => !group.total || full(group))
  )
    result.push("all");
  return result;
}
