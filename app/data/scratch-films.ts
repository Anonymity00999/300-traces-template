import type { OpeningTimes } from "../participant-data";

export type ScratchFilm = {
  id: string;
  titleZh: string;
  titleEn: string;
  // Bilibili pages open only after the surface is revealed.
  kind: "external";
  url: string;
};

// Keep these IDs stable when changing sources so earlier reveals still open the same films.
export const SCRATCH_FILMS_ENABLED = true;
export const SCRATCH_FILMS: readonly ScratchFilm[] = [
  { id: "film-one", titleZh: "蓝调时刻纯享", titleEn: "Blue hour, uninterrupted", kind: "external", url: "https://www.bilibili.com/video/BV1zJCyzJErx/?p=2" },
  { id: "film-two", titleZh: "在海边哼歌 (⁄ ⁄•⁄ω⁄•⁄ ⁄)", titleEn: "Humming by the sea (⁄ ⁄•⁄ω⁄•⁄ ⁄)", kind: "external", url: "https://www.bilibili.com/video/BV1zJCyzJErx/?p=3" },
];

export function openedScratchFilms(readIds: ReadonlySet<string>): ScratchFilm[] {
  const opened: ScratchFilm[] = [];
  for (const key of readIds) {
    const film = SCRATCH_FILMS.find((item) => key === `film-${item.id}`);
    if (film) opened.push(film);
  }
  return opened;
}

// A reset only covers the cards. Keep the actual openings for progress and export.
export function revealedScratchFilm(readIds: ReadonlySet<string>, times: OpeningTimes = {}, resetAt?: string) {
  const opened = openedScratchFilms(readIds);
  if (!resetAt) return opened[0]; // Original passes retained the first choice.
  let latest = resetAt;
  let selected: ScratchFilm | undefined;
  for (const film of opened) {
    const at = times[`film-${film.id}`]?.lastOpenedAt;
    if (at && at > latest) {
      latest = at;
      selected = film;
    }
  }
  return selected;
}

// Order rapid reset/reveal actions even when two activations share a millisecond.
export function nextScratchTime(times: OpeningTimes, resetAt?: string) {
  const previous = SCRATCH_FILMS.reduce((latest, film) => {
    const at = times[`film-${film.id}`]?.lastOpenedAt;
    return at && at > latest ? at : latest;
  }, resetAt ?? "");
  return new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();
}
