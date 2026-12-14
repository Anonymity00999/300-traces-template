import { FILM_POST_URL, publicFilmPost } from "./data/film-post";
import { openingLink } from "./opening-link";
import type { CopyLocale } from "./page-copy";
import { recordActivity } from "./reader-activity";

const href = publicFilmPost(FILM_POST_URL);

export function FilmPostLink({ locale }: { locale: CopyLocale }) {
  if (!href) return null;
  return (
    <a
      className="film-post-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      {...openingLink(() => recordActivity({ kind: "film-post-open" }))}
    >
      {locale === "zh" ? "去知乎活动帖发出邀请" : "Invite someone on Zhihu (post in Chinese)"}
      <span aria-hidden="true">↗</span>
    </a>
  );
}
