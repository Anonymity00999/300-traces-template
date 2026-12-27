import { useEffect, useMemo, useRef, useState } from "react";
import {
  approvedFragmentAsset, formatMinute, makeStaticFragmentReader, PLAYBACK_MS,
  selectWindow, VISIBLE_LIMIT, windowBounds, type PublicFragment
} from "./comment-fragment-logic";
import { approvedFragmentFiles } from "./data/approved-comment-fragments";
import "./comment-fragments.css";

const reader = makeStaticFragmentReader(async href => {
  const response = await fetch(href, { credentials: "omit", cache: "force-cache" });
  if (!response.ok) throw new Error("Static fragment asset unavailable");
  return response.json();
});
type Props = { date: string; center: number; locale: "zh" | "en"; reducedMotion: boolean; ready: boolean };
type Loaded = { path?: string; fragments: PublicFragment[]; failed?: boolean };
function Fragment({ item }: { item: PublicFragment }) {
  return <li className="historical-fragment" data-sense={item.tag}>
    <div className="historical-fragment-meta">
      <time dateTime={item.date + "T" + item.time}>{item.time}</time>
      <span>{item.author}</span>
    </div>
    <p>{item.text}</p>
    <small>{item.sourceUrl ? <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{item.sourceLabel}</a> : item.sourceLabel}</small>
  </li>;
}
export function CommentFragmentWindow({ date, center, locale, reducedMotion, ready }: Props) {
  const zh = locale === "zh";
  const path = approvedFragmentAsset(date, approvedFragmentFiles);
  const [loaded, setLoaded] = useState<Loaded>();
  const [visibleCount, setVisibleCount] = useState(1);
  const [paused, setPaused] = useState(false);
  const [all, setAll] = useState(false);
  const [pageVisible, setPageVisible] = useState(() => typeof document !== "undefined" && !document.hidden);
  const [inViewport, setInViewport] = useState(false);
  const frame = useRef<HTMLElement>(null);
  useEffect(() => {
    let alive = true;
    setVisibleCount(1); setPaused(false); setAll(false);
    if (!ready || !path) return;
    void reader(date, path).then(
      fragments => { if (alive) setLoaded({ path, fragments }); },
      () => { if (alive) setLoaded({ path, fragments: [], failed: true }); }
    );
    return () => { alive = false; };
  }, [date, path, center, ready]);
  useEffect(() => {
    const update = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    const element = frame.current;
    if (!element || !ready || !path) return;
    if (typeof IntersectionObserver === "undefined") { setInViewport(true); return; }
    const observer = new IntersectionObserver(entries => setInViewport(entries.some(entry => entry.isIntersecting)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready, path, loaded?.path]);
  const fragments = useMemo(() => selectWindow(loaded?.path === path ? loaded?.fragments ?? [] : [], date, center),
    [loaded, path, date, center]);
  useEffect(() => {
    if (!ready || !inViewport || !pageVisible || reducedMotion || paused || all ||
        visibleCount >= fragments.length) return;
    const timer = window.setTimeout(() => setVisibleCount(n => Math.min(n + 1, fragments.length)), PLAYBACK_MS);
    return () => window.clearTimeout(timer);
  }, [visibleCount, fragments.length, ready, inViewport, pageVisible, reducedMotion, paused, all, date, center]);

  // An empty unpublished manifest displays no fabricated messages and makes zero requests.
  if (!path || !ready || loaded?.path !== path) return null;
  const continuous = !reducedMotion && !all;
  const current = continuous ? fragments.slice(Math.max(0, visibleCount - VISIBLE_LIMIT), visibleCount) : fragments;
  const [from, to] = windowBounds(center);
  return <aside className="historical-fragment-window" ref={frame} aria-labelledby="historical-fragment-heading">
    <div className="historical-fragment-heading">
      <h2 id="historical-fragment-heading">{zh ? "评论碎片" : "Fragments of past voices"}</h2>
      <p>{date} · {formatMinute(from)}—{formatMinute(to)} · {zh ? "历史回放" : "Historical replay"}</p>
    </div>
    {loaded?.failed ? <p>{zh ? "这一段档案暂未能载入。" : "This portion of the archive is unavailable."}</p>
    : !fragments.length ? <p>{zh ? "这段时间，没有留下可公开的声音。" : "No public fragments have been recorded in this interval."}</p>
    : <>
      <ol className="historical-fragment-list" data-motion={continuous ? "on" : "off"} aria-live="off">{current.map(item => <Fragment key={item.id} item={item} />)}</ol>
      {!reducedMotion && <div className="historical-fragment-actions">
        {!all && visibleCount < fragments.length && <button type="button" className="quiet-link" onClick={() => setPaused(value => !value)}>{paused ? (zh ? "继续" : "Resume") : (zh ? "暂停" : "Pause")}</button>}
        <button type="button" className="quiet-link" aria-pressed={all} onClick={() => setAll(value => !value)}>{all ? (zh ? "回到渐现" : "Resume gradual display") : (zh ? "查看全部" : "Read all")}</button>
      </div>}
    </>}
  </aside>;
}
