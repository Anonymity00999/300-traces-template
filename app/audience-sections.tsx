import { useEffect, useRef, useState } from "react";
import type { ContributionMode } from "./contributions";
import { contributionTitle, type PublicContribution } from "./contribution-logic";

type Props = {
  locale: "zh" | "en";
  stories: readonly PublicContribution[];
  films: readonly PublicContribution[];
  order: number;
  onOpen: (id: string) => void;
  onContribute: (mode: ContributionMode) => void;
};

const pageSize = 6;

function Collection({
  items,
  mode,
  order,
  locale,
  onOpen,
  onContribute,
}: Omit<Props, "stories" | "films"> & {
  mode: ContributionMode;
  items: readonly PublicContribution[];
}) {
  const zh = locale === "zh";
  const film = mode === "film";
  const id = film ? "film-notes" : "village-contributions";
  const [count, setCount] = useState(pageSize);
  const target = useRef<HTMLLIElement>(null);
  const visited = useRef(false);
  const here = typeof window !== "undefined" && window.location.hash === "#" + id;
  const publication = here ? new URLSearchParams(location.search).get("publication") : null;
  const selected = publication
    ? items.findIndex((item) => item.id + "-" + item.revision === publication)
    : -1;
  const visible = selected < 0 ? count : Math.max(count, items.length - selected);
  useEffect(() => {
    if (!here || visited.current || !items.length) return;
    const entry = target.current || document.getElementById(id);
    const frame = requestAnimationFrame(() => {
      entry?.scrollIntoView({ block: "center" });
      visited.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [here, id, items.length, selected]);
  const heading = film ? (zh ? "观影区" : "Films we watched together") : zh ? "投稿区" : "From the village";
  const invite = film
    ? zh
      ? "写下电影名"
      : "Share a film"
    : zh
      ? "分享三月见闻"
      : "Share a moment in March";
  return (
    <section
      className={"audience-shelf is-" + mode}
      style={{ order }}
      id={id}
      aria-labelledby={id + "-heading"}
    >
      <header>
        <h2 id={id + "-heading"}>{heading}</h2>
        <button type="button" onClick={() => onContribute(mode)} aria-haspopup="dialog">
          {invite} <span aria-hidden="true">＋</span>
        </button>
      </header>
      <ul>
        {items
          .slice(-visible)
          .reverse()
          .map((item) => {
            const title = contributionTitle(item, locale);
            const note = zh ? item.excerpt : item.excerptEn || item.excerpt;
            const day = Number(item.date.slice(-2));
            const current = item.id + "-" + item.revision === publication;
            return (
              <li key={item.id} ref={current ? target : null}>
                <div className="audience-byline">
                  {!film && <time dateTime={item.date}>{zh ? "3 月 " + day + " 日" : day + " March"}</time>}
                  <bdi>{item.name || (zh ? "一位村友" : "A villager")}</bdi>
                </div>
                <div>
                  <h3>
                    {film ? (
                      <bdi>{title}</bdi>
                    ) : (
                      <a
                        href={item.url}
                        rel="noopener noreferrer"
                        target="_blank"
                        onClick={() => onOpen(item.id)}
                      >
                        <bdi>{title}</bdi> <span aria-hidden="true">↗</span>
                      </a>
                    )}
                  </h3>
                  {note && <p dir="auto">{note}</p>}
                </div>
              </li>
            );
          })}
      </ul>
      {visible < items.length && (
        <button type="button" onClick={() => setCount(visible + pageSize)}>
          {zh ? "再看一些" : "Show more"}
        </button>
      )}
    </section>
  );
}

// Keep the space entirely empty until a moderator publishes the first entry in each collection.
export function AudienceSections({ stories, films, ...props }: Props) {
  return (
    <>
      {stories.length > 0 && <Collection {...props} mode="story" items={stories} />}
      {films.length > 0 && <Collection {...props} mode="film" items={films} />}
    </>
  );
}
