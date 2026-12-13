"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { defaultPageCopy } from "./page-copy";
import { AccessibilityControls } from "./accessibility";
import { initialReaderLocale } from "./reader-labels";
import { LOCALE_KEY, localRead, localWrite } from "./reader-storage";

type InstructionEntry = {
  id: string;
  instruction: string;
  instructionEn?: string;
  createdAt: string;
  fixed?: boolean;
};

const STORAGE_KEY = "300-traces-instruction-library-v1";
const SEED_ENTRIES: InstructionEntry[] = [
  {
    id: "zhihu-march-week-mention",
    instruction: defaultPageCopy("zh").filmInvitation,
    instructionEn: defaultPageCopy("en").filmInvitation,
    createdAt: "2026-03-16T00:00:00.000Z",
    fixed: true,
  },
];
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
    saved: "已经保存到这台设备。",
    session: "已保留在本次页面。",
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
    saved: "Saved on this device.",
    session: "Changes will be lost if you leave or reload this page.",
    back: "Back to the archive",
    toggle: "中文",
    fixed: "Pinned instruction",
  },
} as const;

function validEntries(): InstructionEntry[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value)
      ? value.filter((item): item is InstructionEntry =>
          Boolean(
            item &&
              typeof item.id === "string" &&
              typeof item.instruction === "string" &&
              typeof item.createdAt === "string" &&
              !item.fixed,
          ),
        )
      : [];
  } catch {
    return [];
  }
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function saveEntries(entries: InstructionEntry[]) {
  try {
    // The current invitation comes from the site, not the reader’s saved notes.
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.filter((entry) => !entry.fixed)));
    return true;
  } catch {
    return false;
  }
}

export function InstructionLibrary() {
  const [locale, setLocale] = useState(() => initialReaderLocale(localRead(LOCALE_KEY)));
  const [entries, setEntries] = useState<InstructionEntry[]>([]);
  const [instruction, setInstruction] = useState("");
  const [saveStatus, setSaveStatus] = useState<"saved" | "session" | null>(null);
  const contributeRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const text = copy[locale];
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = `${text.title} · ${locale === "zh" ? "300条痕迹" : "300 Traces"}`;
  }, [locale, text.title]);

  useEffect(() => {
    const stored = validEntries();
    setEntries([...SEED_ENTRIES, ...stored]);
  }, []);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = instruction.trim();
    if (!value) return;
    const next = [...entries, { id: newId(), instruction: value, createdAt: new Date().toISOString() }];
    setEntries(next);
    setSaveStatus(saveEntries(next) ? "saved" : "session");
    setInstruction("");
  }

  function remove(id: string) {
    if (SEED_ENTRIES.some((entry) => entry.id === id)) return;
    const index = entries.filter((entry) => !entry.fixed).findIndex((entry) => entry.id === id);
    const next = entries.filter((entry) => entry.id !== id);
    setEntries(next);
    setSaveStatus(saveEntries(next) ? "saved" : "session");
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
                setSaveStatus(null);
              }}
              placeholder={text.instructionPlaceholder}
            />
          </label>
          <div className="instruction-library-form-actions">
            <button className="open-button" type="submit">
              {text.add}
            </button>
            {saveStatus && (
              <span className="instruction-library-feedback" role="status" aria-live="polite">
                {saveStatus === "saved" ? text.saved : text.session}
              </span>
            )}
          </div>
        </form>
      </details>
      <section ref={listRef} className="instruction-library-list" aria-live="polite">
        {entries.length ? (
          entries.map((entry) => (
            <article
              className={entry.fixed ? "instruction-card is-fixed" : "instruction-card"}
              key={entry.id}
            >
              <div className="instruction-card-meta">
                <span>
                  {entry.fixed
                    ? text.fixed
                    : new Date(entry.createdAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-AU")}
                </span>
              </div>
              <p>{locale === "en" ? entry.instructionEn || entry.instruction : entry.instruction}</p>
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
            </article>
          ))
        ) : (
          <p className="instruction-library-empty">{text.empty}</p>
        )}
      </section>
    </main>
  );
}
