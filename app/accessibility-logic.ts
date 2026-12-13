export type ReadingPreferences = { enabled: boolean; captions: boolean; textSize: "standard" | "large" | "larger"; reduceMotion: boolean };
export const DEFAULT_READING_PREFERENCES: ReadingPreferences = { enabled: false, captions: false, textSize: "standard", reduceMotion: false };

export function normalizeReadingPreferences(value: unknown): ReadingPreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_READING_PREFERENCES };
  const p = value as Record<string, unknown>;
  return {
    // Normalise stored options; activation for a new entry is decided separately.
    enabled: typeof p.enabled === "boolean" ? p.enabled : p.captions === true || p.reduceMotion === true || p.textSize === "large" || p.textSize === "larger",
    captions: typeof p.captions === "boolean" ? p.captions : p.enabled === true,
    reduceMotion: p.reduceMotion === true,
    textSize: p.textSize === "large" || p.textSize === "larger" ? p.textSize : "standard",
  };
}

/** Keep useful options, but every new document starts in ordinary mode.
 * Also use this when saving: another tab must never inherit an active mode.
 */
export function ordinaryEntryPreferences(value: unknown): ReadingPreferences {
  return { ...normalizeReadingPreferences(value), enabled: false };
}
