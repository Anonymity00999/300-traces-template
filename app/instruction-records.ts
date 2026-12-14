import { defaultPageCopy, type CopyLocale } from "./page-copy.ts";
import type { ReaderActivity } from "./reader-activity.ts";

export const STEPS = ["ready", "started", "done"] as const;
export type Step = (typeof STEPS)[number];
export type InstructionEntry = {
  id: string;
  instruction: string;
  instructionEn?: string;
  createdAt: string;
  fixed?: boolean;
  step?: Step;
};

export const STORAGE_KEY = "300-traces-instruction-library-v1";
export const PINNED_ID = "zhihu-march-week-mention";
const passPattern = /^[A-Za-z0-9_-]{16,80}$/;
const legacyPinnedKey = STORAGE_KEY + ":progress:" + PINNED_ID;
export const pinnedKey = (pass: string) => legacyPinnedKey + ":" + pass;
export function validStep(value: unknown): Step {
  return STEPS.find((step) => step === value) ?? "ready";
}

type Card = InstructionEntry & { owner?: string };
type Store = Pick<Storage, "getItem" | "setItem">;

// Preserve every other reader's data during a one-card edit. A malformed
// library must never be overwritten by treating a parse error as an empty list.
function storedCards(storage: Store): unknown[] {
  const cards: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
  if (!Array.isArray(cards)) throw new Error("Invalid local instructions");
  return cards;
}
function isCard(item: unknown): item is Card {
  if (!item || typeof item !== "object") return false;
  const card = item as Card;
  return !card.fixed && typeof card.id === "string" && card.id !== PINNED_ID &&
    /^[a-zA-Z0-9_-]{1,72}$/.test(card.id) &&
    typeof card.instruction === "string" && Boolean(card.instruction.trim()) &&
    typeof card.createdAt === "string" && Number.isFinite(Date.parse(card.createdAt));
}

export function readLibrary(pass: string, invitation: InstructionEntry, storage?: Store) {
  try {
    const store = storage ?? window.localStorage;
    const pinned = store.getItem(pinnedKey(pass)) ?? store.getItem(legacyPinnedKey);
    const cards = storedCards(store).filter(isCard).filter(card => card.owner === pass || card.owner === undefined);
    return [{ ...invitation, step: validStep(pinned) }, ...cards];
  } catch {
    return [invitation];
  }
}

export function saveInstruction(pass: string, card: InstructionEntry, action: "add" | "update" | "remove", storage?: Store) {
  if (!passPattern.test(pass)) return false;
  try {
    const store = storage ?? window.localStorage;
    if (card.id === PINNED_ID) {
      if (action !== "update") return false;
      store.setItem(pinnedKey(pass), validStep(card.step));
      return true;
    }
    if (!isCard(card)) return false;
    const cards = storedCards(store);
    const index = cards.findIndex(candidate => isCard(candidate) && candidate.id === card.id);
    if (action === "add") {
      if (index !== -1) return false;
      cards.push({ ...card, owner: pass });
    } else {
      const existing = cards[index];
      if (!isCard(existing) || (existing.owner !== undefined && existing.owner !== pass)) return false;
      if (action === "remove") cards.splice(index, 1);
      else cards[index] = { ...existing, owner: pass, step: validStep(card.step) };
    }
    store.setItem(STORAGE_KEY, JSON.stringify(cards));
    return true;
  } catch {
    return false;
  }
}

// Older browser-only cards stay visible in the library. Only an explicit
// progress change establishes ownership. Never export the underlying record.
export function instructionActivities(pass: string, locale: CopyLocale, storage?: Store): ReaderActivity[] {
  if (!passPattern.test(pass)) return [];
  try {
    const store = storage ?? window.localStorage;
    const result: ReaderActivity[] = [];
    const pinned = store.getItem(pinnedKey(pass));
    if (pinned && validStep(pinned) === pinned) {
      result.push({
        kind: "instruction", id: "instruction-" + PINNED_ID,
        title: defaultPageCopy(locale).filmInvitation, status: validStep(pinned),
      });
    }
    for (const card of storedCards(store)) {
      if (!isCard(card) || card.owner !== pass) continue;
      result.push({
        kind: "instruction", id: "instruction-" + card.id,
        title: card.instruction, status: validStep(card.step), at: card.createdAt,
      });
    }
    return result;
  } catch {
    return [];
  }
}
