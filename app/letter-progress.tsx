import { useEffect, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";
import { savedLetters, type LetterKey } from "./feedback-keys";
import type { CopyLocale } from "./page-copy";
import { newRecordId } from "./record-id";
import { recordActivity } from "./reader-activity";

const labels = {
  zh: { received: "已收到", read: "已读", handled: "已处理" },
  en: { received: "Received", read: "Read", handled: "Handled" },
};
type Progress = {
  code: string;
  status: keyof typeof labels.zh;
  updates: number;
  updatedAt: string;
};

// A lookup is always reader-initiated. Never poll the inbox in the background.
export function LetterProgress({ locale, pass }: { locale: CopyLocale; pass: string }) {
  const zh = locale === "zh";
  const [letters] = useState(() => savedLetters(pass));
  const [index, setIndex] = useState(0);
  const selected = letters[index];
  const [result, setResult] = useState<Progress>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const updateId = useRef("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  if (!selected) return null;

  function clear() {
    setResult(undefined);
    setError("");
    setNotice("");
    updateId.current = "";
  }

  async function request(appending: boolean, letter: LetterKey = selected) {
    if (active.current) return;
    setNotice("");
    setError("");
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    if (appending && !updateId.current) updateId.current = newRecordId().replace(/-/g, "");
    try {
      const response = await archiveRequest("/api/guestbook", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          receiptKey: letter.key,
          ...(appending
            ? { action: "followUp", updateId: updateId.current, message: note.trim() }
            : { action: "status" }),
        }),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        setResult(undefined);
        setError(zh ? "暂时找不到这份回执。" : "We couldn’t find this receipt.");
        return;
      }
      if (response.status === 422 && data?.code === "full") {
        setError(zh ? "这封信已满，请另发一封。" : "This thread is full. Please send a new message.");
        return;
      }
      if (
        response.status !== 200 ||
        data?.ok !== true ||
        data.code !== letter.code ||
        !Object.prototype.hasOwnProperty.call(labels.zh, data.status) ||
        !Number.isInteger(data.updates) ||
        !Number.isFinite(Date.parse(data.updatedAt)) ||
        (appending && data.updateId !== updateId.current)
      )
        throw Error();
      setResult(data);
      if (!letter.legacy) {
        recordActivity(
          {
            kind: appending ? "follow-up" : "feedback-status",
            receipt: letter.code,
            status: data.status,
            ...(appending ? { at: data.updatedAt } : {}),
          },
          pass,
        );
      }
      if (appending) {
        setNote("");
        updateId.current = "";
        setNotice(
          zh ? "✓ 已收到你的补充，和原信放在一起了。" : "✓ Your update has been added to your message.",
        );
      }
    } catch {
      if (!controller.signal.aborted)
        setError(
          appending
            ? zh
              ? "还未确认收到，请保留这页并重试。"
              : "Delivery unconfirmed. Keep this page open and try again."
            : zh
              ? "暂时查不到最新进度，请稍后重试。"
              : "We couldn’t check the latest status. Try again later.",
        );
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <details
      className="letter-progress"
      onToggle={(event) => {
        if (event.currentTarget.open && !result && !note) void request(false);
      }}
    >
      <summary>{zh ? "查进度 · 补充反馈" : "Check status or send an update"}</summary>
      <fieldset disabled={busy} aria-busy={busy}>
        {letters.length > 1 && (
          <label>
            {zh ? "选择回执" : "Choose a receipt"}
            <select
              value={index}
              disabled={!!note}
              onChange={(event) => {
                const next = event.currentTarget.selectedIndex;
                if (!letters[next]) return;
                clear();
                setIndex(next);
                void request(false, letters[next]);
              }}
            >
              {letters.map((item, i) => (
                <option key={i} value={i}>
                  {item.code} · {new Date(item.receivedAt).toLocaleDateString(zh ? "zh-CN" : "en-AU")}
                </option>
              ))}
            </select>
          </label>
        )}
        {(result || error) && (
          <button type="button" className="letter-check" onClick={() => void request(false)}>
            {zh ? "刷新进度" : "Refresh status"}
          </button>
        )}
        <div role="status">
          {busy
            ? zh
              ? "正在确认…"
              : "Checking…"
            : result && (
                <span className="letter-state" data-state={result.status}>
                  {result.code} · {labels[locale][result.status]} ·{" "}
                  {zh ? `补充 ${result.updates} 次` : `Updates: ${result.updates}`}
                  <time dateTime={result.updatedAt}>
                    {new Date(result.updatedAt).toLocaleString(zh ? "zh-CN" : "en-AU")}
                  </time>
                </span>
              )}
          {notice}
        </div>
        {result && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) void request(true);
            }}
          >
            <label>
              {zh ? "补充进度" : "Send an update"}
              <textarea
                rows={3}
                value={note}
                maxLength={1600}
                required
                onChange={(e) => {
                  setNote(e.target.value);
                  updateId.current = "";
                  setError("");
                  setNotice("");
                }}
              />
            </label>
            <button className="read-button" type="submit" disabled={!note.trim()}>
              {zh ? "送出补充" : "Send update"}
            </button>
          </form>
        )}
        {error && <span role="alert">{error}</span>}
      </fieldset>
    </details>
  );
}
