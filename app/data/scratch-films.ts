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

export function revealedScratchFilm(readIds: ReadonlySet<string>): ScratchFilm | undefined {
  for (const key of readIds) {
    const film = SCRATCH_FILMS.find((item) => key === `film-${item.id}`);
    if (film) return film;
  }
}
