import { useEffect, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";
import { isLetterKey, localLetterId, markLetterLinked, savedLetters, type LetterKey } from "./feedback-keys";
import type { CopyLocale } from "./page-copy";
import { newRecordId, receiptCode } from "./record-id";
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

type LinkedLetter = { id: string; code: string; receivedAt: string };
type Letter = LinkedLetter | LetterKey;

function fromPointer(value: unknown): LinkedLetter {
  const item = value as { id?: unknown; createdAt?: unknown };
  if (!isLetterKey(item?.id) || typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)))
    throw Error("Invalid feedback record");
  return { id: item.id, code: receiptCode(item.id), receivedAt: item.createdAt };
}

async function query(body: object, signal: AbortSignal) {
  const response = await archiveRequest("/api/guestbook", {
    method: "POST", cache: "no-store", redirect: "error", signal,
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (signal.aborted || response.status !== 200 || data?.ok !== true)
    throw Error(response.status === 422 && data?.code === "full" ? "full" : String(response.status));
  return data;
}

// Reader-initiated only. Opening the menu or receiving an acknowledgement
// must not poll the server or request the contents of private messages.
export function LetterProgress({ locale, pass, label }: { locale: CopyLocale; pass: string; label?: string }) {
  const zh = locale === "zh";
  const [letters, setLetters] = useState<Letter[]>([]);
  const [index, setIndex] = useState(0);
  const selected = letters[index];
  const [result, setResult] = useState<Progress>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const updateId = useRef("");
  const active = useRef<AbortController | null>(null);
  const triedLink = useRef(new Set<string>());
  useEffect(() => () => active.current?.abort(), []);
  if (!pass) return null;

  async function request(action: "list" | "status" | "followUp", choice = index) {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    setNotice("");
    setError("");
    const appending = action === "followUp";
    let letter: Letter | undefined = letters[choice];
    try {
      if (action === "list") {
        const saved = savedLetters(pass);
        let remote: LinkedLetter[];
        try {
          const data = await query({ action: "letters", participantKey: pass }, signal);
          if (!Array.isArray(data.items) || data.items.length > 20) throw Error("Invalid list");
          remote = data.items.map(fromPointer);
        } catch (error) {
          // Old browser-local receipts can still work if the index is unavailable.
          if (!saved.length || signal.aborted) throw error;
          remote = [];
          setNotice(zh ? "暂时只能查看本机旧信。" : "Only earlier messages on this device are available right now.");
        }
        const local = await Promise.all(saved.map(async item => {
          if (remote.some(other => other.code === item.code)) {
            const id = await localLetterId(item);
            if (id && remote.some(other => other.id === id)) return;
          }
          // A linked letter can age out of the bounded server index.
          if (isLetterKey(item.linkedId)) return { id: item.linkedId, code: item.code, receivedAt: item.receivedAt };
          return item;
        }));
        if (signal.aborted) return;
        const next: Letter[] = [...remote, ...local.filter((item): item is Letter => !!item)]
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
        setLoaded(true);
        setLetters(next);
        setIndex(0);
        setResult(undefined);
        letter = next[0];
        if (!letter) return;
      }
      if (!letter) return;
      if (action === "status" && choice !== index) {
        updateId.current = "";
        setResult(undefined);
        setIndex(choice);
      }
      if (appending && !updateId.current) updateId.current = newRecordId().replace(/-/g, "");
      const data = await query({
        ...("key" in letter ? { receiptKey: letter.key } : { participantKey: pass, id: letter.id }),
        ...(appending ? { action: "followUp", updateId: updateId.current, message: note.trim() } : { action: "status" }),
      }, signal);
      if (data.code !== letter.code || !Object.prototype.hasOwnProperty.call(labels.zh, data.status) ||
          !Number.isInteger(data.updates) || !Number.isFinite(Date.parse(data.updatedAt)) ||
          (appending && data.updateId !== updateId.current)) throw Error("Invalid status");
      setResult(data);
      // Only after a requested view confirms the old letter. Never pair an
      // older browser-only letter, and never use a short display code as proof.
      if (!appending && "key" in letter && !letter.legacy && !triedLink.current.has(letter.key)) {
        const original = letter;
        triedLink.current.add(original.key);
        try {
          const id = await localLetterId(original);
          if (id && !signal.aborted && savedLetters(pass).some(item => !item.legacy && item.key === original.key)) {
            const linked = fromPointer(await query({ action: "linkLetter", participantKey: pass, receiptKey: original.key }, signal));
            if (linked.id === id && linked.code === original.code && linked.receivedAt === original.receivedAt) {
              markLetterLinked(original, pass, linked.id);
              setLetters(items => items.map(item => "key" in item && item.key === original.key ? linked : item));
            }
          }
        } catch {
          // Failure must not hide the valid local status or block a follow-up.
        }
      }
      if (signal.aborted) return;
      if (!("legacy" in letter && letter.legacy)) {
        recordActivity({
          kind: appending ? "follow-up" : "feedback-status",
          receipt: letter.code, status: data.status, ...(appending ? { at: data.updatedAt } : {}),
        }, pass);
      }
      if (appending) {
        setNote("");
        updateId.current = "";
        setNotice(zh ? "✓ 已收到你的补充，和原信放在一起了。" : "✓ Your update has been added to your message.");
      }
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof Error && reason.message === "full")
        setError(zh ? "这封信已满，请另发一封。" : "This thread is full. Please send a new message.");
      else if (appending)
        setError(zh ? "还未确认收到，请保留这页并重试。" : "Delivery unconfirmed. Keep this page open and try again.");
      else setError(zh ? "暂时查不到最新进度，请稍后重试。" : "We couldn’t check the latest status. Try again later.");
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <details
      className="letter-progress"
      onToggle={(event) => {
        if (event.currentTarget.open && !note) void request("list");
      }}
    >
      <summary>{label ?? (zh ? "查进度 · 补充反馈" : "Check status or send an update")}</summary>
      <fieldset disabled={busy} aria-busy={busy}>
        {letters.length > 1 && (
          <label>
            {zh ? "选择来信" : "Choose a message"}
            <select
              value={index}
              disabled={!!note}
              onChange={(event) => {
                const next = event.currentTarget.selectedIndex;
                if (!letters[next]) return;
                void request("status", next);
              }}
            >
              {letters.map((item, i) => (
                <option key={i} value={i}>
                  {i + 1} · {new Date(item.receivedAt).toLocaleString(zh ? "zh-CN" : "en-AU")}
                </option>
              ))}
            </select>
          </label>
        )}
        {(loaded || error) && (
          <button type="button" className="letter-check" onClick={() => void request(selected ? "status" : "list")}>
            {zh ? "刷新进度" : "Refresh status"}
          </button>
        )}
        <div role="status">
          {!busy && loaded && !selected && !error && (zh ? "这个回执码下暂时查不到来信。" : "We couldn’t find messages for this receipt code.")}
          {busy
            ? zh
              ? "正在确认…"
              : "Checking…"
            : result && (
                <span className="letter-state" data-state={result.status}>
                  {labels[locale][result.status]} ·{" "}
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
              if (note.trim()) void request("followUp");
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
