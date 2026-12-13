import type { OpeningTimes } from "../participant-data";
import { bilibiliEmbedUrl, filmForLocale } from "../media.ts";

export type ScratchFilm = {
  id: string;
  titleZh: string;
  titleEn: string;
  kind: "external";
  // Keep the original Bilibili part URL for existing passes and the maintenance catalogue.
  url: string;
  vimeoUrl?: string;
};

// Keep these IDs stable when changing sources so earlier reveals still open the same films.
export const SCRATCH_FILMS_ENABLED = true;
export const SCRATCH_FILMS: readonly ScratchFilm[] = [
  {
    id: "film-one",
    titleZh: "蓝调时刻纯享",
    titleEn: "Blue Hour, Uninterrupted",
    kind: "external",
    url: "https://www.bilibili.com/video/BV1zJCyzJErx/?p=2",
    vimeoUrl: "https://vimeo.com/1254903227",
  },
  {
    id: "film-two",
    titleZh: "在海边哼歌 (⁄ ⁄•⁄ω⁄•⁄ ⁄)",
    titleEn: "Humming by the Sea (⁄ ⁄•⁄ω⁄•⁄ ⁄)",
    kind: "external",
    url: "https://www.bilibili.com/video/BV1zJCyzJErx/?p=3",
    vimeoUrl: "https://vimeo.com/1255000878",
  },
];

// The first usable source is also the link saved in the reader’s export.
export function scratchFilmSources(film: Pick<ScratchFilm, "url" | "vimeoUrl">, locale: "zh" | "en") {
  const id = /^https:\/\/vimeo\.com\/([1-9]\d*)\/?$/.exec(film.vimeoUrl ?? "")?.[1];
  const vimeo = id ? `https://vimeo.com/${id}` : "";
  const bilibili = bilibiliEmbedUrl(film.url) ? film.url : "";
  const preferred = filmForLocale(locale, vimeo, bilibili);
  const other = filmForLocale(locale, vimeo, bilibili, preferred.route === "vimeo" ? "bilibili" : "vimeo");
  return [preferred, other].filter((source) => source.sourceUrl);
}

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
