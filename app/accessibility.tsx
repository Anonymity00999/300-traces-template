import { listenMedia, mediaQuery, scrollToBlock } from "./browser-support.ts";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import "./accessibility.css";
import { DEFAULT_READING_PREFERENCES as defaults, ordinaryEntryPreferences, type ReadingPreferences as Preferences } from "./accessibility-logic";

const KEY = "300-traces-accessibility-v1";
const Context = createContext({ preferences: defaults, reducedMotion: false, systemMotion: false, update: (_next: Partial<Preferences>) => {} });
export const useAccessibility = () => useContext(Context);
function savedPreferences(): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || "null");
    return ordinaryEntryPreferences(p);
  } catch { /* Storage is optional; all controls work for the current visit. */ }
  return defaults;
}
export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(savedPreferences);
  const [systemMotion, setSystemMotion] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const motion = mediaQuery("(prefers-reduced-motion: reduce)");
    const change = () => setSystemMotion(Boolean(motion?.matches));
    change();
    return listenMedia(motion, change);
  }, []);
  const reducedMotion = systemMotion || (preferences.enabled && preferences.reduceMotion);
  useEffect(() => {
    // A history-cache restore is another entry, but returning from an external
    // article or changing tabs during the same visit must not reset the reader.
    const entry = (event: PageTransitionEvent) => {
      if (event.persisted) setPreferences(previous => ({ ...previous, enabled: false }));
    };
    window.addEventListener("pageshow", entry);
    return () => window.removeEventListener("pageshow", entry);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.readingEnabled = preferences.enabled ? "on" : "off";
    delete root.dataset.readingContrast;
    root.dataset.readingCaptions = preferences.enabled && preferences.captions ? "on" : "off";
    root.dataset.readingSize = preferences.enabled ? preferences.textSize : "standard";
    root.dataset.readingMotion = reducedMotion ? "reduced" : "full";
    delete root.dataset.readingMode;
    try { localStorage.setItem(KEY, JSON.stringify(ordinaryEntryPreferences(preferences))); } catch { /* Current settings remain usable. */ }
  }, [preferences, reducedMotion]);
  return <Context.Provider value={{ preferences, reducedMotion, systemMotion, update: (next) => setPreferences((p) => ({ ...p, ...next })) }}>{children}</Context.Provider>;
}

export function useModalDialog(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const previousPadding = document.body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    const background = new Map<HTMLElement, boolean>();
    let branch: HTMLElement = dialog;
    while (branch.parentElement && branch !== document.body) {
      for (const sibling of branch.parentElement.children) if (sibling instanceof HTMLElement && sibling !== branch && !["SCRIPT", "STYLE", "LINK"].includes(sibling.tagName)) { background.set(sibling, sibling.inert); sibling.inert = true; }
      branch = branch.parentElement;
    }
    const targets = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), iframe, summary, [tabindex="0"]')).filter((e) => e.tabIndex >= 0 && e.getClientRects().length && !e.closest('[hidden], [inert], [aria-hidden="true"]'));
    const frame = requestAnimationFrame(() => {
      if (!dialog.contains(document.activeElement)) (targets()[0] || dialog).focus({ preventScroll: true });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); return; }
      if (event.key !== "Tab") return;
      const items = targets();
      if (!items.length) { event.preventDefault(); dialog.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (!dialog.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    };
    const onFocus = (event: FocusEvent) => { if (event.target instanceof Node && !dialog.contains(event.target)) (targets()[0] || dialog).focus({ preventScroll: true }); };
    document.addEventListener("keydown", onKey); document.addEventListener("focusin", onFocus);
    return () => {
      cancelAnimationFrame(frame); document.removeEventListener("keydown", onKey); document.removeEventListener("focusin", onFocus);
      background.forEach((value, node) => { node.inert = value; });
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPadding;
      if (previous?.isConnected && !previous.closest("[inert]")) previous.focus({ preventScroll: true });
    };
  }, [open, ref]);
}
export function SkipLinks({ locale }: { locale: "zh" | "en" }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = nav.current;
    if (!root) return;
    // A previously focused skip link must not remain over the page when
    // the reader switches to a trackpad, mouse wheel, or touchscreen.
    const pointerScroll = () => {
      if (root.contains(document.activeElement)) root.dataset.scrollInput = "pointer";
    };
    const keyboardInput = (event: KeyboardEvent) => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey) delete root.dataset.scrollInput;
    };
    window.addEventListener("wheel", pointerScroll, { passive: true, capture: true });
    window.addEventListener("touchmove", pointerScroll, { passive: true, capture: true });
    window.addEventListener("keydown", keyboardInput, true);
    return () => {
      window.removeEventListener("wheel", pointerScroll, true);
      window.removeEventListener("touchmove", pointerScroll, true);
      window.removeEventListener("keydown", keyboardInput, true);
    };
  }, []);
  return <nav ref={nav} className="skip-content-nav" aria-label={locale === "zh" ? "跳至内容" : "Skip to content"}><a className="skip-to-content" href="#encounter-heading">{locale === "zh" ? "跳至阅读" : "Skip to reading"}</a><a className="skip-to-content" href="#media-entrance-heading">{locale === "zh" ? "跳至主片" : "Skip to film"}</a><a className="skip-to-content" href="#period-sound-heading">{locale === "zh" ? "跳至声音" : "Skip to sound"}</a></nav>;
}
export function AccessibilityControls({ locale }: { locale: "zh" | "en" }) {
  const zh = locale === "zh";
  const { preferences, systemMotion, update } = useAccessibility();
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState<"saved" | "session" | "reset" | "enabled" | "disabled" | "">("");
  const ref = useRef<HTMLElement>(null);
  useModalDialog(ref, open, () => setOpen(false));
  useEffect(() => {
    const entry = (event: PageTransitionEvent) => {
      if (event.persisted) { setOpen(false); setFeedback(""); }
    };
    window.addEventListener("pageshow", entry);
    return () => window.removeEventListener("pageshow", entry);
  }, []);
  function change(next: Partial<Preferences>, reset = false) {
    update(next);
    try { localStorage.setItem(KEY, JSON.stringify(ordinaryEntryPreferences({ ...preferences, ...next }))); setFeedback(reset ? "reset" : typeof next.enabled === "boolean" ? (next.enabled ? "enabled" : "disabled") : "saved"); }
    catch { setFeedback("session"); }
  }
  function jump(id: string) { setOpen(false); requestAnimationFrame(() => { const target = document.getElementById(id); target?.focus({ preventScroll: true }); scrollToBlock(target, "start"); }); }
  const sections = [["media-entrance-heading", zh ? "影像" : "Film"], ["encounter-heading", zh ? "阅读" : "Reading"], ["period-heading", zh ? "日期与图片" : "Dates & images"], ["period-sound-heading", zh ? "声音与文字稿" : "Sound & transcripts"], ["scratch-film-title", zh ? "彩蛋" : "Surprise"]].filter(([id]) => typeof document !== "undefined" && document.getElementById(id));
  const changed = preferences.enabled || preferences.captions || preferences.textSize !== "standard" || preferences.reduceMotion;
  return <>
    <button className="quiet-link accessibility-entry" type="button" aria-label={zh ? `无障碍设置${preferences.enabled ? "，已开启" : ""}` : `Accessibility settings${preferences.enabled ? ", enabled" : ""}`} aria-haspopup="dialog" aria-expanded={open} onClick={(event) => {
      // Some browsers leave focus on the document after a pointer click.
      event.currentTarget.focus({ preventScroll: true });
      setFeedback("");
      setOpen(true);
    }}>{zh ? "无障碍" : "Accessibility"}</button>
    {open && createPortal(<div className="dialog-backdrop accessibility-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section ref={ref} className="accessibility-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="accessibility-title" lang={zh ? "zh-CN" : "en"}>
        <button className="dialog-close" type="button" aria-label={zh ? "关闭" : "Close"} onClick={() => setOpen(false)}>×</button>
        <h2 id="accessibility-title">{zh ? "无障碍" : "Accessibility"}</h2>
        <label className="accessibility-toggle accessibility-master"><span>{zh ? "开启无障碍模式" : "Enable accessibility mode"}</span><input type="checkbox" checked={preferences.enabled} onChange={event => change({ enabled: event.target.checked, ...(event.target.checked ? { captions: true } : {}) })} /></label>
        {preferences.enabled && <><fieldset><legend>{zh ? "字号" : "Text size"}</legend><div className="accessibility-options">{(["standard", "large", "larger"] as const).map((size, i) => <label key={size}><input type="radio" name="reading-text-size" checked={preferences.textSize === size} onChange={() => change({ textSize: size })} /><span className={`accessibility-size-sample size-${size}`} aria-hidden="true">Aa</span><span>{(zh ? ["标准", "大", "更大"] : ["Standard", "Large", "Larger"])[i]}</span></label>)}</div></fieldset>
        <div className="accessibility-toggles">
          <label className="accessibility-toggle"><span>{zh ? "开启字幕" : "Enable captions"}</span><input type="checkbox" checked={preferences.captions} onChange={event => change({ captions: event.target.checked })} /></label>
          <label className="accessibility-toggle"><span>{zh ? "减少动态效果" : "Reduce motion"}{systemMotion && <small>{zh ? "跟随系统" : "System setting"}</small>}</span><input type="checkbox" checked={systemMotion || preferences.reduceMotion} disabled={systemMotion} onChange={(event) => change({ reduceMotion: event.target.checked })} /></label>
        </div></>}
        {sections.length > 0 && <nav aria-label={zh ? "跳至栏目" : "Jump to section"}><h3>{zh ? "直接前往" : "Jump to"}</h3><div>{sections.map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}<span aria-hidden="true">↗</span></button>)}</div></nav>}
        <footer className="accessibility-footer"><button type="button" disabled={!changed} onClick={() => change(defaults, true)}>{zh ? "恢复默认" : "Reset settings"}</button><span role="status" aria-atomic="true">{feedback === "session" ? (zh ? "已应用于本次访问" : "Applied for this visit only") : feedback === "reset" ? (zh ? "已恢复默认" : "Settings reset") : feedback === "enabled" ? (zh ? "已开启" : "Enabled") : feedback === "disabled" ? (zh ? "已关闭" : "Disabled") : feedback === "saved" ? (zh ? "已保存" : "Saved") : ""}</span></footer>
      </section>
    </div>, document.body)}
  </>;
}
