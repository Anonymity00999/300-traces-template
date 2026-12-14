"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { defaultPageCopy } from "./page-copy";
import { AccessibilityControls } from "./accessibility";
import { initialReaderLocale } from "./reader-labels";
import { LOCALE_KEY, PASSPORT_KEY, localRead, localWrite, makePassport } from "./reader-storage";
import { FilmPostLink } from "./film-invitation";
import { recordActivity } from "./reader-activity";
import {
  PINNED_ID, STEPS, STORAGE_KEY, pinnedKey, readLibrary, saveInstruction, validStep,
  type InstructionEntry, type Step,
} from "./instruction-records";
import { ReceiptMark } from "./receipt";

type Notice = { id: string; action: "added" | "removed" | "updated" | "completed"; saved: boolean };

const invitation: InstructionEntry = {
  id: PINNED_ID,
  instruction: defaultPageCopy("zh").filmInvitation,
  instructionEn: defaultPageCopy("en").filmInvitation,
  createdAt: "2026-03-16T00:00:00.000Z",
  fixed: true,
};
const copy = {
  zh: {
    title: "指令库",
    eyebrow: "留存的指令",
    contribute: "添加指令",
    instruction: "指令",
    instructionPlaceholder: "写下要保留的指令…",
    add: "加入指令库",
    remove: "移除",
    empty: "这里还没有指令。",
    added: "已加入指令库，保存在此浏览器。",
    removed: "已从指令库移除。",
    updated: "进度已保存在此浏览器。",
    completed: "完成了！进度已保存在此浏览器。",
    session: "未能保存。更改仅在本次页面有效。",
    view: "查看指令",
    progress: "指令进度",
    ready: "未开始",
    started: "进行中",
    done: "已完成",
    back: "回到阅读档案",
    toggle: "EN",
    fixed: "固定指令",
  },
  en: {
    title: "Instruction library",
    eyebrow: "Saved instructions",
    contribute: "Add an instruction",
    instruction: "Instruction",
    instructionPlaceholder: "Write your instruction here…",
    add: "Add to library",
    remove: "Remove",
    empty: "No instructions yet.",
    added: "Added to your library in this browser.",
    removed: "Removed from your library.",
    updated: "Progress saved in this browser.",
    completed: "Done! Progress saved in this browser.",
    session: "Couldn’t save your changes. They’ll be lost when you leave or reload this page.",
    view: "View instruction",
    progress: "Progress",
    ready: "Not started",
    started: "In progress",
    done: "Done",
    back: "Back to the archive",
    toggle: "中文",
    fixed: "Pinned instruction",
  },
} as const;

// Reuse the reader's pass on this standalone page. Unassigned cards in
// 300-traces-instruction-library-v1 are never silently included in exports.
function libraryPass() {
  const saved = localRead(PASSPORT_KEY);
  if (saved && /^[a-zA-Z0-9_-]{16,80}$/.test(saved)) return saved;
  const pass = makePassport();
  localWrite(PASSPORT_KEY, pass);
  return pass;
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function InstructionLibrary() {
  const [locale, setLocale] = useState(() => initialReaderLocale(localRead(LOCALE_KEY)));
  const [pass, setPass] = useState(libraryPass);
  const [entries, setEntries] = useState<InstructionEntry[]>(() => readLibrary(pass, invitation));
  const [instruction, setInstruction] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const contributeRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const text = copy[locale];
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = `${text.title} · ${locale === "zh" ? "300条痕迹" : "300 Traces"}`;
  }, [locale, text.title]);

  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.storageArea !== window.localStorage) return;
      if (event.key === PASSPORT_KEY || event.key === null) {
        const current = libraryPass();
        setPass(current);
        setEntries(readLibrary(current, invitation));
        setInstruction("");
      } else if (event.key === STORAGE_KEY || event.key === pinnedKey(pass)) {
        setEntries(readLibrary(pass, invitation));
      } else return;
      setNotice(null);
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [pass]);

  function save(entry: InstructionEntry, action: "add" | "update" | "remove") {
    if (localRead(PASSPORT_KEY) !== pass || !saveInstruction(pass, entry, action)) return false;
    recordActivity({
      kind: "instruction-step", id: "instruction-" + entry.id,
      status: action === "add" ? "added" : action === "remove" ? "removed" : validStep(entry.step),
    }, pass);
    return true;
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = instruction.trim();
    if (!value) return;
    const id = newId();
    const card = { id, instruction: value, createdAt: new Date().toISOString() };
    const next = [...entries, card];
    setEntries(next);
    setNotice({ id, action: "added", saved: save(card, "add") });
    setInstruction("");
  }

  function changeStep(entry: InstructionEntry, step: Step) {
    const changed = { ...entry, step };
    const next = entries.map((item) => (item.id === entry.id ? changed : item));
    setEntries(next);
    setNotice({
      id: entry.id,
      action: step === "done" ? "completed" : "updated",
      saved: save(changed, "update"),
    });
  }

  function remove(id: string) {
    const card = entries.find(entry => entry.id === id);
    if (!card || card.fixed) return;
    const index = entries.filter((entry) => !entry.fixed).findIndex((entry) => entry.id === id);
    const next = entries.filter((entry) => entry.id !== id);
    setEntries(next);
    setNotice({ id, action: "removed", saved: save(card, "remove") });
    requestAnimationFrame(() => {
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>(
        ".instruction-card-actions button",
      );
      (buttons?.[index] || buttons?.[index - 1] || contributeRef.current)?.focus({ preventScroll: true });
    });
  }

  function toggleLocale() {
    const next = locale === "zh" ? "en" : "zh";
    setLocale(next);
    localWrite(LOCALE_KEY, next);
  }

  function feedback(visible: boolean) {
    return (
      <div role="status" aria-atomic="true">
        {visible && notice && (
          <span className="instruction-library-feedback" data-saved={notice.saved}>
            {notice.saved && <ReceiptMark key={notice.id + notice.action} />}
            {notice.saved ? text[notice.action] : text.session}
          </span>
        )}
      </div>
    );
  }

  return (
    <main className="instruction-library-shell" lang={locale === "zh" ? "zh-CN" : "en"}>
      <header className="instruction-library-header">
        <a className="wordmark" href="/" aria-label={text.back}>
          <span className="wordmark-mark" aria-hidden="true">
            ◌
          </span>
          <span>300 traces</span>
        </a>
        <nav aria-label={locale === "zh" ? "页面工具" : "Page tools"}>
          <a className="instruction-library-back" href="/">
            {text.back}
          </a>
          <button className="language-switch" type="button" onClick={toggleLocale}>
            {text.toggle}
          </button>
          <AccessibilityControls locale={locale} />
        </nav>
      </header>
      <section className="instruction-library-intro">
        <span className="eyebrow">{text.eyebrow}</span>
        <h1>{text.title}</h1>
      </section>
      <details className="instruction-library-contribute">
        <summary ref={contributeRef}>
          {text.contribute}
          <span aria-hidden="true">＋</span>
        </summary>
        <form className="instruction-library-form" onSubmit={add}>
          <label>
            {text.instruction}
            <textarea
              required
              value={instruction}
              onChange={(event) => {
                setInstruction(event.target.value);
                setNotice(null);
              }}
              placeholder={text.instructionPlaceholder}
            />
          </label>
          <div className="instruction-library-form-actions">
            <button className="open-button" type="submit">
              {text.add}
            </button>
            {feedback(notice?.action === "added")}
            {notice?.action === "added" && (
              <button
                type="button"
                className="instruction-view"
                onClick={() => {
                  const card = document.getElementById("instruction-" + notice.id);
                  card?.focus({ preventScroll: true });
                  card?.scrollIntoView({ block: "nearest" });
                }}
              >
                {text.view} <span aria-hidden="true">↓</span>
              </button>
            )}
          </div>
        </form>
      </details>
      {feedback(notice?.action === "removed")}
      <section ref={listRef} className="instruction-library-list">
        {entries.length ? (
          entries.map((entry) => (
            <article
              className={entry.fixed ? "instruction-card is-fixed" : "instruction-card"}
              key={entry.id}
              id={"instruction-" + entry.id}
              tabIndex={-1}
              aria-labelledby={"instruction-text-" + entry.id}
              data-step={validStep(entry.step)}
            >
              <div className="instruction-card-meta">
                <span>
                  {entry.fixed
                    ? text.fixed
                    : new Date(entry.createdAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-AU")}
                </span>
              </div>
              <p id={"instruction-text-" + entry.id}>
                {locale === "en" ? entry.instructionEn || entry.instruction : entry.instruction}
              </p>
              {entry.fixed && <FilmPostLink locale={locale} />}
              <div className="instruction-card-footer">
                <div
                  role="radiogroup"
                  aria-label={text.progress}
                  aria-describedby={"instruction-text-" + entry.id}
                  className="instruction-steps"
                >
                  {STEPS.map((step) => (
                    <label key={step}>
                      <input
                        type="radio"
                        name={"instruction-progress-" + entry.id}
                        value={step}
                        checked={validStep(entry.step) === step}
                        onChange={() => changeStep(entry, step)}
                      />
                      <span>{text[step]}</span>
                    </label>
                  ))}
                </div>
                {!entry.fixed && (
                  <div className="instruction-card-actions">
                    <button
                      type="button"
                      aria-label={`${text.remove}: ${entry.instruction.slice(0, 160)}`}
                      onClick={() => remove(entry.id)}
                    >
                      {text.remove}
                    </button>
                  </div>
                )}
              </div>
              {feedback(notice?.id === entry.id && notice.action !== "added")}
            </article>
          ))
        ) : (
          <p className="instruction-library-empty">{text.empty}</p>
        )}
      </section>
    </main>
  );
}
