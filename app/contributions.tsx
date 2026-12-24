import { reconcileContributionExport } from "./reader-export";
import { observePublicRefresh } from "./public-refresh";
import { receiptCode, newRecordId } from "./record-id";
import { ReceiptMark, ReceiptDetails, ReceiptCopy } from "./receipt";
import { localSubmissionHistory } from "./reader-storage";
import { recordActivity } from "./reader-activity";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { archiveRequest } from "./archive-service";
import { useModalDialog } from "./accessibility";
import {
  CONTRIBUTION_DATES,
  publicationPath,
  visibleContribution,
  contributionName,
  contributionTitle,
  type ContributionInput,
  type PublicContribution,
} from "./contribution-logic";
import "./contributions.css";

export type ContributionMode = "story" | "film";
type Draft = ContributionInput & { id: string };
type Receipt = { id: string; createdAt: string; duplicate?: boolean };
type ReviewProgress = Receipt & {
  kind?: "film";
  date: string;
  revision: number;
  status: "pending" | "approved" | "not-used" | "unconfirmed";
};
import { CHANNEL } from "./contribution-channel";
const removedEvent = "300-traces-contribution-withdrawn";
const copy = {
  zh: {
    title: "投稿",
    story: "三月见闻",
    film: "一起看的电影",
    filmTitle: "电影名",
    filmNote: "散场后，还记得什么？（选填）",
    filmHint: "审核通过后，片名、感想和昵称会出现在观影区。请别留下票号或联系方式。",
    filmThanks: "谢谢你留下这场电影的记忆。",
    close: "关闭投稿",
    url: "外部链接",
    date: "属于哪一天",
    name: "昵称（选填，公开显示）",
    heading: "标题（选填）",
    excerpt: "想分享的事（选填）",
    send: "提交审核",
    sending: "正在提交…",
    sent: "投稿已收到，等待审核。",
    received: "投稿已收到。",
    thanks: (day: number) => `谢谢你与我们分享 3 月 ${day} 日的见闻。`,
    progress: "查看投稿进度",
    refreshing: "正在查询…",
    refresh: "刷新进度",
    empty: "这个回执码下暂时查不到近期投稿。",
    unavailable: "暂时查不到进度，请稍后再试。",
    checkLater: "查询较频繁，请稍后再试。",
    status: { pending: "等待审核", approved: "已收录", "not-used": "本次未收录", unconfirmed: "结果待确认" },
    visit: "查看收录",
    another: "再投一条",
    failed: "尚未确认收到投稿，请重试。",
    invalid_url: "请填写可公开访问的完整网页链接。",
    invalid_date: "请选择3月16日至22日中的一天。",
    invalid_fields: "请检查链接和文字长度。",
    rate_limited: "投稿较频繁，请稍后再试。",
    submission_conflict: "这份投稿的内容有变化，请修改后重试。",
  },
  en: {
    title: "Contribute",
    story: "A moment in March",
    film: "A film we watched together",
    filmTitle: "Film title",
    filmNote: "What stayed with you after the film? (optional)",
    filmHint:
      "Once approved, your film title, note and nickname will appear in the film section. Please leave out ticket numbers and contact details.",
    filmThanks: "Thank you for sharing a memory of this film.",
    close: "Close contribution form",
    url: "Link to a public webpage",
    date: "Which day does this relate to?",
    name: "Nickname (optional, shown publicly)",
    heading: "Title (optional)",
    excerpt: "What would you like to share? (optional)",
    send: "Submit for review",
    sending: "Submitting…",
    sent: "We’ve received your contribution. It’s awaiting review.",
    received: "We’ve received your contribution.",
    thanks: (day: number) => `Thank you for sharing a moment from ${day} March.`,
    progress: "Check submission status",
    refreshing: "Checking…",
    refresh: "Refresh status",
    empty: "We couldn’t find recent submissions for this receipt code.",
    unavailable: "We couldn’t check the status. Please try again later.",
    checkLater: "Too many requests. Please try again later.",
    status: {
      pending: "Awaiting review",
      approved: "Published",
      "not-used": "Not selected this time",
      unconfirmed: "Awaiting confirmation",
    },
    visit: "View in archive",
    another: "Contribute again",
    failed: "We couldn’t confirm whether your contribution went through. Please try again.",
    invalid_url: "Enter the full URL of a public webpage.",
    invalid_date: "Choose a day from 16 to 22 March.",
    invalid_fields: "Check the link and make sure each field is within its character limit.",
    rate_limited: "Too many submissions. Please try again later.",
    submission_conflict: "This contribution has changed. Edit it and try again.",
  },
};

function validProgress(item: ReviewProgress) {
  return (
    item &&
    typeof item.id === "string" &&
    /^[a-f0-9-]{20,80}$/i.test(item.id) &&
    typeof item.createdAt === "string" &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    (item.kind === "film" ? item.date === "" : CONTRIBUTION_DATES.includes(item.date)) &&
    Number.isSafeInteger(item.revision) &&
    item.revision > 0 &&
    typeof item.status === "string" &&
    Object.prototype.hasOwnProperty.call(copy.zh.status, item.status)
  );
}

export function ContributionProgress({ locale, participantKey }: { locale: "zh" | "en"; participantKey: string }) {
  const t = copy[locale];
  const [items, setItems] = useState<ReviewProgress[]>([]);
  const [state, setState] = useState<"idle" | "checking" | "ready" | "error" | "rate_limited">("idle");
  const request = useRef<AbortController | null>(null);
  const previous = useRef(new Map<string, string>());
  useEffect(() => () => request.current?.abort(), []);
  async function check() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState("checking");
    setItems([]);
    try {
      const localIds = localSubmissionHistory()
        .filter(
          (item) =>
            item.path === "/api/contributions" &&
            item.userCode === participantKey &&
            /^[a-f0-9-]{20,80}$/i.test(item.id),
        )
        .slice(-5)
        .map((item) => item.id);
      const response = await archiveRequest("/api/contributions", {
        method: "POST",
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "receipts", participantKey, localIds }),
      });
      if (controller.signal.aborted) return;
      if (response.status === 429) return setState("rate_limited");
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (
        response.status !== 200 ||
        result?.ok !== true ||
        !Array.isArray(result.items) ||
        result.items.length > 5 ||
        !result.items.every(validProgress)
      )
        throw new Error("unconfirmed");
      // The receipt endpoint already checked ownership. A refresh is not
      // a new review event, and no separate request is needed for export.
      reconcileContributionExport(participantKey, result.items);
      const states = new Map<string, string>();
      for (const item of result.items as ReviewProgress[]) {
        states.set(item.id, item.status);
        // A receipt may be newer than a public snapshot already on this page.
        // Only a confirmed withdrawal can hide its own revision and older ones.
        if (item.status === "not-used") {
          window.dispatchEvent(new CustomEvent(removedEvent, {
            detail: { id: item.id, revision: item.revision },
          }));
        }
        if (previous.current.get(item.id) === item.status) continue;
        recordActivity(
          {
            kind: "contribution-status",
            id: item.id,
            receipt: receiptCode(item.id),
            status: item.status,
          },
          participantKey,
        );
      }
      previous.current = states;
      setItems(result.items);
      setState("ready");
    } catch {
      if (!controller.signal.aborted) setState("error");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <details
      className="contribution-progress"
      onToggle={(event) => {
        if (event.currentTarget.open) void check();
        else {
          request.current?.abort();
          request.current = null;
          setState("idle");
          setItems([]);
        }
      }}
    >
      <summary>{t.progress}</summary>
      <div role="status" aria-live="polite">
        {state === "checking" && t.refreshing}
        {state === "error" && t.unavailable}
        {state === "rate_limited" && t.checkLater}
        {state === "ready" && !items.length && t.empty}
        {items.length > 0 && (
          <ul>
            {items.map((item) => (
              <li key={item.id} data-state={item.status}>
                <strong>{t.status[item.status]}</strong>
                {item.status === "approved" && (
                  <a target="_blank" rel="noopener noreferrer" href={publicationPath(item)}>
                    {t.visit} ↗
                  </a>
                )}
                <span>{item.kind === "film" ? t.film : t.story}</span>
                <ReceiptDetails receivedAt={item.createdAt} locale={locale} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="quiet-link" disabled={state === "checking"} onClick={check}>
        {t.refresh}
      </button>
    </details>
  );
}
export function useContributions() {
  const [items, setItems] = useState<PublicContribution[]>([]);
  useEffect(() => {
    let live = true, generation = 0;
    const withdrawals = new Map<string, number>();
    const currentOnly = (item: PublicContribution) => {
      const removed = withdrawals.get(item.id);
      return removed === undefined || item.revision > removed;
    };
    const remove = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (typeof detail?.id !== "string" || !Number.isSafeInteger(detail.revision)) return;
      if ((withdrawals.get(detail.id) ?? 0) >= detail.revision) return;
      withdrawals.set(detail.id, detail.revision);
      setItems(old => old.every(currentOnly) ? old : old.filter(currentOnly));
    };
    window.addEventListener(removedEvent, remove);
    const refresh = async (force = false) => {
      const current = ++generation;
      const revision = new URLSearchParams(location.search).get("publication");
      try {
        const response = await archiveRequest(
          `/api/contributions${revision || force ? `?revision=${encodeURIComponent(revision || String(Date.now()))}` : ""}`,
          { cache: revision || force ? "no-store" : "default" },
        );
        if (!response.ok) return;
        const data = await response.json();
        if (live && generation === current && Array.isArray(data?.items) && data.items.every(visibleContribution))
          setItems(data.items.filter(currentOnly));
      } catch {
        /* Static archive and the last verified contributions stay usable. */
      }
    };
    const stop = observePublicRefresh(refresh, 60_000);
    const update = (event: StorageEvent) => {
      if (event.key === CHANNEL) void refresh(true);
    };
    window.addEventListener("storage", update);
    return () => {
      live = false;
      stop();
      window.removeEventListener("storage", update);
      window.removeEventListener(removedEvent, remove);
    };
  }, []);
  return items;
}

export function ContributionDialog({
  initialMode = "story",
  locale,
  date,
  participantKey,
  onClose,
  onSubmitted,
}: {
  locale: "zh" | "en";
  date: string;
  participantKey: string;
  onClose: () => void;
  initialMode?: ContributionMode;
  onSubmitted: (draft: Draft, receipt: Receipt) => void;
}) {
  const t = copy[locale];
  // Preserve the original draft key. Switching topics must not publish or erase the other draft.
  const draftKey = (mode: ContributionMode) =>
    `trace-archive-contribution-draft:${participantKey}${mode === "film" ? ":film" : ""}`;
  function blank(mode: ContributionMode): Draft {
    return {
      id: newRecordId(),
      participantKey,
      title: "",
      name: "",
      excerpt: "",
      url: "",
      ...(mode === "film" ? { kind: "film", date: "" } : { date }),
    };
  }
  function readDraft(mode: ContributionMode): Draft {
    const fresh = blank(mode);
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey(mode)) || "null");
      if (
        saved?.id &&
        saved.kind === fresh.kind &&
        typeof saved.url === "string" &&
        (mode === "film" ? !saved.url && !saved.date : CONTRIBUTION_DATES.includes(saved.date))
      )
        return { ...fresh, ...saved, participantKey };
    } catch {
      /* Start with the selected day. */
    }
    return fresh;
  }
  const [draft, setDraft] = useState(() => readDraft(initialMode));
  const film = draft.kind === "film";
  const mode = film ? "film" : "story";
  const key = draftKey(mode);
  const drafts = useRef<Partial<Record<ContributionMode, Draft>>>({});
  function switchTo(next: ContributionMode) {
    if (next === mode || submitting.current) return;
    drafts.current[mode] = draft;
    setError("");
    setDraft(drafts.current[next] ?? readDraft(next));
  }
  const [busy, setBusy] = useState(false),
    [sent, setSent] = useState<Receipt | null>(null),
    [error, setError] = useState("");
  const dialog = useRef<HTMLElement>(null),
    errorRef = useRef<HTMLParagraphElement>(null),
    receiptRef = useRef<HTMLParagraphElement>(null),
    submitting = useRef(false),
    alive = useRef(true);
  useModalDialog(dialog, true, onClose);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!sent)
      try {
        localStorage.setItem(key, JSON.stringify(draft));
      } catch {
        /* In-memory draft remains available. */
      }
  }, [draft, key, sent]);
  useEffect(() => {
    if (error) errorRef.current?.focus({ preventScroll: true });
  }, [error]);
  useEffect(() => {
    if (sent) receiptRef.current?.focus({ preventScroll: true });
  }, [sent]);
  const update = (field: keyof ContributionInput, value: string) => {
    setError("");
    setDraft((previous) => ({ ...previous, [field]: value, id: newRecordId() }));
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const submitted = { ...draft, participantKey };
    try {
      const response = await archiveRequest("/api/contributions", {
        method: "POST",
        headers: { "content-type": "application/json", "x-archive-submission-id": submitted.id },
        body: JSON.stringify(submitted),
      });
      const result = await response.json();
      if (
        (response.status !== 200 && response.status !== 201) ||
        result.ok === false ||
        result.accepted !== true ||
        result.id !== submitted.id ||
        typeof result.createdAt !== "string" ||
        !Number.isFinite(Date.parse(result.createdAt))
      )
        throw new Error(result.code || "failed");
      onSubmitted(submitted, result);
      recordActivity(
        {
          kind: "contribution",
          id: result.id,
          at: result.createdAt,
          receipt: receiptCode(result.id),
          status: "pending",
        },
        participantKey,
      );
      try {
        if (JSON.parse(localStorage.getItem(key) || "null")?.id === submitted.id)
          localStorage.removeItem(key);
      } catch {
        /* A later draft must not be erased by an earlier reply. */
      }
      delete drafts.current[mode];
      if (alive.current) setSent(result);
    } catch (reason) {
      if (alive.current) {
        const code = reason instanceof Error ? reason.message : "failed";
        const message = t[code as keyof typeof t];
        setError(
          typeof message === "string" &&
            ["invalid_url", "invalid_date", "invalid_fields", "rate_limited", "submission_conflict"].includes(
              code,
            )
            ? message
            : t.failed,
        );
      }
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div
      className="dialog-backdrop contribution-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        ref={dialog}
        className="passport-dialog contribution-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="contribution-title"
        tabIndex={-1}
      >
        <button className="dialog-close" type="button" onClick={onClose} aria-label={t.close}>
          ×
        </button>
        <h2 id="contribution-title">{t.title}</h2>
        {!sent && (
          <ContributionProgress key={participantKey} locale={locale} participantKey={participantKey} />
        )}
        {sent ? (
          <div className="contribution-receipt">
            <p ref={receiptRef} role="status" tabIndex={-1}>
              <ReceiptMark />
              <strong>{film ? t.filmThanks : t.thanks(Number(draft.date.slice(-2)))}</strong>
              {sent.duplicate ? t.received : t.sent}
              <ReceiptDetails receivedAt={sent.createdAt} locale={locale} />
            </p>
            <ReceiptCopy pass={participantKey} locale={locale} />
            <button
              className="read-button"
              type="button"
              onClick={() => {
                setDraft(blank(mode));
                setSent(null);
                requestAnimationFrame(() =>
                  document.getElementById(film ? "contribution-heading" : "contribution-url")?.focus(),
                );
              }}
            >
              {t.another}
            </button>
            <button className="quiet-link" type="button" onClick={onClose}>
              {locale === "zh" ? "收起" : "Close"}
            </button>
            <ContributionProgress key={participantKey} locale={locale} participantKey={participantKey} />
          </div>
        ) : (
          <form onSubmit={submit} aria-busy={busy}>
            <div
              id="contribution-kind"
              role="group"
              aria-label={locale === "zh" ? "投稿类型" : "Contribution type"}
            >
              {(["story", "film"] as const).map((value) => (
                <button
                  key={value}
                  value={value}
                  type="button"
                  disabled={busy}
                  aria-pressed={mode === value}
                  onClick={() => switchTo(value)}
                >
                  {t[value]}
                </button>
              ))}
            </div>
            {film ? (
              <p className="film-note-hint" id="film-note-hint">
                {t.filmHint}
              </p>
            ) : (
              <>
                <label htmlFor="contribution-url">{t.url}</label>
                <input
                  id="contribution-url"
                  name="url"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  maxLength={2048}
                  required
                  value={draft.url}
                  onChange={(event) => update("url", event.target.value)}
                  aria-describedby={error ? "contribution-error" : undefined}
                  disabled={busy}
                />
                <label htmlFor="contribution-date">{t.date}</label>
                <select
                  id="contribution-date"
                  value={draft.date}
                  onChange={(event) => update("date", event.target.value)}
                  disabled={busy}
                >
                  {CONTRIBUTION_DATES.map((day) => (
                    <option key={day} value={day}>
                      {locale === "zh"
                        ? `2026年3月${Number(day.slice(-2))}日`
                        : `${Number(day.slice(-2))} March 2026`}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label htmlFor="contribution-heading">{film ? t.filmTitle : t.heading}</label>
            <input
              id="contribution-heading"
              required={film}
              aria-describedby={film ? "film-note-hint" : undefined}
              maxLength={160}
              value={draft.title}
              onChange={(event) => update("title", event.target.value)}
              disabled={busy}
            />
            <label htmlFor="contribution-story">{film ? t.filmNote : t.excerpt}</label>
            <textarea
              id="contribution-story"
              rows={3}
              maxLength={500}
              value={draft.excerpt}
              onChange={(event) => update("excerpt", event.target.value)}
              disabled={busy}
            />
            <label htmlFor="contribution-name">{t.name}</label>
            <input
              id="contribution-name"
              maxLength={50}
              autoComplete="nickname"
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              disabled={busy}
            />
            {error && (
              <p
                id="contribution-error"
                ref={errorRef}
                className="contribution-error"
                role="alert"
                tabIndex={-1}
              >
                {error}
              </p>
            )}
            <button className="read-button" type="submit" disabled={busy}>
              {busy ? t.sending : t.send}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
export function ContributionLayer({
  items,
  locale,
  onOpen,
}: {
  items: PublicContribution[];
  locale: "zh" | "en";
  onOpen: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <section
      className="week-contributions"
      id="week-contributions"
      aria-labelledby="week-contributions-title"
    >
      <h3 id="week-contributions-title" className="eyebrow">
        {locale === "zh" ? "村民见闻" : "From the village"}
      </h3>
      <div className="period-event-list">
        {items.map((item) => (
          <article className="period-event" key={item.id}>
            <a
              className="period-event-main"
              href={item.url}
              target="_blank"
              rel="noreferrer"
              onClick={() => onOpen(item.id)}
            >
              <span className="period-fragment-meta">{contributionName(item.name, locale)}</span>
              <strong>{contributionTitle(item, locale)}</strong>
              {(locale === "en" ? item.excerptEn || item.excerpt : item.excerpt) && (
                <span>{locale === "en" ? item.excerptEn || item.excerpt : item.excerpt}</span>
              )}
              <b>{locale === "zh" ? "穿梭" : "Open link"} ↗</b>
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
