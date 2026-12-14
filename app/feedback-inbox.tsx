import { receiptCode } from "./record-id";
import { useEffect, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";

const states = ["received", "read", "handled"] as const;
type Status = (typeof states)[number];
type Letter = {
  id: string;
  rating?: number;
  message?: string;
  contact?: string;
  createdAt: string;
  status: Status;
  revision: number;
  updatedAt?: string;
  updates?: { createdAt: string; message: string }[];
};
export type InboxPage = { items: Letter[]; cursor?: string | null };
const endpoint = "/api/admin?feedback=1";

export async function readInbox(key: string, signal: AbortSignal, cursor?: string): Promise<InboxPage> {
  const url = cursor ? endpoint + "&cursor=" + encodeURIComponent(cursor) : endpoint;
  const response = await archiveRequest(url, {
    signal,
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { "x-archive-admin-key": key },
  });
  if (response.status === 401 || response.status === 403) throw Error("unauthorised");
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.items)) throw Error("inbox_unavailable");
  return data;
}

function combine(previous: Letter[], incoming: Letter[]) {
  const byId = new Map(previous.map((item) => [item.id, item]));
  for (const item of incoming) {
    if ((byId.get(item.id)?.revision ?? -1) <= item.revision) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt),
  );
}

type InboxProps = {
  reviewKey: string;
  zh: boolean;
  firstPage: InboxPage;
  onExpired: () => void;
};

export function FeedbackInbox({ reviewKey, zh, firstPage, onExpired }: InboxProps) {
  const [items, setItems] = useState(() => combine([], firstPage.items));
  const [cursor, setCursor] = useState(firstPage.cursor);
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<AbortController | null>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const labels = zh
    ? { all: "全部", received: "未读", read: "已读", handled: "已处理" }
    : { all: "All", received: "Unread", read: "Read", handled: "Handled" };
  const mark = zh
    ? { received: "标为未读", read: "标为已读", handled: "标为已处理" }
    : { received: "Mark as unread", read: "Mark as read", handled: "Mark as handled" };
  const term = query.trim().toLowerCase();
  const matches = items.filter((item) =>
    [
      receiptCode(item.id),
      item.message,
      item.contact,
      ...(item.updates ?? []).map((update) => update.message),
    ].some((value) => value?.toLowerCase().includes(term)),
  );
  const filtered = matches.filter((item) => filter === "all" || item.status === filter);

  // Keep cursors, searches, contacts and item bodies in this mounted session only.
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await task(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const code = reason instanceof Error ? reason.message : "";
      if (code === "unauthorised") return onExpired();
      setError(
        code === "conflict"
          ? zh
            ? "这封来信的状态已更改，请刷新列表后重试。"
            : "This message has changed. Refresh the list and try again."
          : zh
            ? "操作未确认，请刷新列表后重试。"
            : "We couldn’t confirm the result. Refresh the list and try again.",
      );
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  function load(next?: string) {
    void run(async (signal) => {
      const page = await readInbox(reviewKey, signal, next);
      if (signal.aborted) return;
      setItems((old) => combine(next ? old : [], page.items));
      setCursor(page.cursor);
      setNotice(
        next ? (zh ? "已载入更多来信。" : "More messages loaded.") : zh ? "列表已刷新。" : "List refreshed.",
      );
      if (next) summary.current?.focus();
    });
  }

  function change(item: Letter, status: Status) {
    void run(async (signal) => {
      const response = await archiveRequest(endpoint, {
        method: "POST",
        signal,
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: { "content-type": "application/json", "x-archive-admin-key": reviewKey },
        body: JSON.stringify({ id: item.id, status, expectedRevision: item.revision }),
      });
      if (response.status === 401 || response.status === 403) throw Error("unauthorised");
      if (response.status === 409) throw Error("conflict");
      const result = await response.json();
      if (
        !response.ok ||
        result.ok !== true ||
        result.item?.id !== item.id ||
        result.item.status !== status ||
        !(result.item.revision > item.revision)
      )
        throw Error("inbox_unavailable");
      if (signal.aborted) return;
      setItems((old) => old.map((entry) => (entry.id === item.id ? result.item : entry)));
      setNotice(
        zh
          ? `来信 ${receiptCode(item.id)} 已更新为「${labels[status]}」。`
          : `${receiptCode(item.id)} marked as ${labels[status].toLowerCase()}.`,
      );
      summary.current?.focus({ preventScroll: true });
    });
  }

  async function copyContact(contact: string) {
    setNotice("");
    try {
      await navigator.clipboard.writeText(contact);
      setNotice(zh ? "联系方式已复制。" : "Contact details copied.");
    } catch {
      setNotice(zh ? "请选中联系方式后手动复制。" : "Select the contact details and copy them manually.");
    }
  }

  return (
    <section className="feedback-inbox" aria-label={zh ? "私密来信" : "Private feedback"}>
      <div className="review-tools">
        <label className="inbox-search">
          {zh ? "搜索已加载的来信" : "Search loaded messages"}
          <input
            type="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            placeholder={zh ? "回执编号、留言或邮箱" : "Receipt number, message or email"}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button type="button" className="quiet-link" disabled={busy} onClick={() => load()}>
          {zh ? "刷新列表" : "Refresh list"}
        </button>
      </div>
      <nav className="review-filters" aria-label={zh ? "来信状态" : "Message status"}>
        {(["all", ...states] as const).map((id) => (
          <button
            key={id}
            className="quiet-link"
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {labels[id]}{" "}
            <span>{id === "all" ? matches.length : matches.filter((item) => item.status === id).length}</span>
          </button>
        ))}
      </nav>
      <p role="status" className="review-notice" tabIndex={-1} ref={summary}>
        {busy ? (zh ? "正在更新…" : "Updating…") : notice}
        {cursor && (zh ? " 还有来信未加载。" : " More messages are available.")}
      </p>
      {!filtered.length && (
        <p className="review-empty">{zh ? "暂无符合条件的来信。" : "No matching messages."}</p>
      )}
      {filtered.map((item) => (
        <article key={item.id} className="review-card inbox-item" data-state={item.status}>
          <div className="review-card-heading">
            <h2>
              {zh ? "来信编号" : "Message ID"} <bdi>{receiptCode(item.id)}</bdi>
            </h2>
            <time dateTime={item.createdAt}>
              {new Date(item.createdAt).toLocaleString(zh ? "zh-CN" : "en-AU")}
            </time>
          </div>
          <p className="inbox-meta">
            <strong>{labels[item.status]}</strong>
            {item.rating && (
              <span>
                {zh ? "评分" : "Rating"} {item.rating} / 5
              </span>
            )}
          </p>
          {item.message && (
            <p className="inbox-message" dir="auto">
              {item.message}
            </p>
          )}
          {item.updates?.map((update, index) => (
            <section key={index} className="inbox-update">
              <p className="inbox-meta">
                <strong>
                  {zh ? "补充进度" : "Follow-up"} · {index + 1}
                </strong>
                <time dateTime={update.createdAt}>
                  {new Date(update.createdAt).toLocaleString(zh ? "zh-CN" : "en-AU")}
                </time>
              </p>
              <p className="inbox-message" dir="auto">
                {update.message}
              </p>
            </section>
          ))}
          {item.contact && (
            <details>
              <summary>{zh ? "联系方式" : "Contact details"}</summary>
              <bdi>{item.contact}</bdi>
              <button type="button" className="quiet-link" onClick={() => void copyContact(item.contact!)}>
                {zh ? "复制联系方式" : "Copy contact details"}
              </button>
            </details>
          )}
          <div className="review-actions">
            {states
              .filter((status) => status !== item.status)
              .map((status) => (
                <button
                  key={status}
                  type="button"
                  data-status={status}
                  className="read-button"
                  disabled={busy}
                  onClick={() => change(item, status)}
                >
                  {mark[status]}
                </button>
              ))}
          </div>
        </article>
      ))}
      {cursor && (
        <button
          className="inbox-load-more read-button"
          type="button"
          disabled={busy}
          onClick={() => load(cursor)}
        >
          {zh ? "加载更多来信" : "Load more messages"}
        </button>
      )}
      {error && (
        <p role="alert" className="review-error">
          {error}
        </p>
      )}
    </section>
  );
}
