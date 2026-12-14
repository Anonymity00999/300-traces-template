import { useEffect, useRef, useState } from "react";
import { archiveRequest } from "./archive-service";
import { forgetLetter, isLetterKey, savedLetters, type LetterKey } from "./feedback-keys";
import type { CopyLocale } from "./page-copy";
import { newRecordId } from "./record-id";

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
export function LetterProgress({ locale, justSent }: { locale: CopyLocale; justSent?: LetterKey }) {
  const zh = locale === "zh";
  const [letters, setLetters] = useState(savedLetters);
  const [selected, setSelected] = useState(justSent?.key ?? letters[0]?.key ?? "");
  const [other, setOther] = useState("");
  const [result, setResult] = useState<Progress>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const updateId = useRef("");
  const active = useRef<AbortController | null>(null);
  const code = selected || other.trim().toLowerCase();
  const stored = letters.some((item) => item.key === selected);
  useEffect(() => () => active.current?.abort(), []);

  function clear() {
    setResult(undefined);
    setError("");
    setNotice("");
    updateId.current = "";
  }

  async function request(appending: boolean) {
    if (active.current) return;
    setNotice("");
    setError("");
    if (!isLetterKey(code)) {
      setError(zh ? "请输入完整的 32 位私密查询码。" : "Enter your 32-character private key.");
      return;
    }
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
          receiptKey: code,
          ...(appending
            ? { action: "followUp", updateId: updateId.current, message: note.trim() }
            : { action: "status" }),
        }),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (response.status === 404) {
        setResult(undefined);
        setError(zh ? "未找到这份回执，请核对查询码。" : "Receipt not found. Check your private key.");
        return;
      }
      if (response.status === 422 && data?.code === "full") {
        setError(zh ? "这封信已满，请另发一封。" : "This thread is full. Please send a new message.");
        return;
      }
      if (
        response.status !== 200 ||
        data?.ok !== true ||
        !/^[0-9A-F]{8}$/.test(data.code) ||
        !Object.hasOwn(labels.zh, data.status) ||
        !Number.isInteger(data.updates) ||
        !Number.isFinite(Date.parse(data.updatedAt)) ||
        (appending && data.updateId !== updateId.current)
      )
        throw Error();
      setResult(data);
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

  async function copy() {
    setNotice("");
    setError("");
    try {
      await navigator.clipboard.writeText(selected);
      setNotice(zh ? "查询码已复制，请妥善保管。" : "Private key copied. Keep it safe.");
    } catch {
      setError(zh ? "请按住查询码复制。" : "Select the private key to copy it.");
    }
  }

  return (
    <details className="letter-progress">
      <summary>
        {selected
          ? zh
            ? "查进度 · 补充反馈"
            : "Check status or send an update"
          : zh
            ? "用私密查询码查进度"
            : "Check status with a private key"}
      </summary>
      <fieldset disabled={busy} aria-busy={busy}>
        {!justSent && letters.length > 0 && (
          <label>
            {zh ? "选择回执" : "Choose a receipt"}
            <select
              value={selected}
              disabled={!!note}
              onChange={(e) => {
                clear();
                setSelected(e.target.value);
                setOther("");
              }}
            >
              {letters.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.code} · {new Date(item.receivedAt).toLocaleDateString(zh ? "zh-CN" : "en-AU")}
                </option>
              ))}
              <option value="">{zh ? "输入其他查询码" : "Enter another key"}</option>
            </select>
          </label>
        )}
        {selected ? (
          <details className="letter-key">
            <summary>
              {zh ? "保存私密查询码，换设备也能查" : "Save your private key for another device"}
            </summary>
            <span>
              {zh
                ? "凭此码可查状态、补充进度，请勿公开。"
                : "Anyone with this key can check the status and add updates. Keep it private."}
            </span>
            <code dir="ltr">{selected}</code>
            <button type="button" onClick={copy}>
              {zh ? "复制查询码" : "Copy private key"}
            </button>
            {stored && (
              <button
                type="button"
                disabled={!!note}
                onClick={() => {
                  if (!forgetLetter(selected)) {
                    setError(zh ? "无法移除此查询码。" : "Couldn’t remove this key.");
                    return;
                  }
                  clear();
                  setLetters(savedLetters());
                  setSelected("");
                  setOther("");
                  setNotice(
                    zh
                      ? "已从本浏览器移除查询码，来信仍保留。"
                      : "Key removed from this browser. Your message is still on file.",
                  );
                }}
              >
                {zh ? "移除本机查询码" : "Forget on this browser"}
              </button>
            )}
          </details>
        ) : (
          <label>
            {zh ? "私密查询码" : "Private key"}
            <input
              type="password"
              autoComplete="off"
              value={other}
              maxLength={64}
              disabled={!!note}
              onChange={(e) => {
                clear();
                setOther(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void request(false);
                }
              }}
            />
          </label>
        )}
        {justSent && selected && !stored && (
          <span>
            {zh ? "本浏览器未保存查询码，请先复制。" : "This browser hasn’t saved your key. Copy it now."}
          </span>
        )}
        <button type="button" className="letter-check" onClick={() => void request(false)}>
          {zh ? "查询处理进度" : "Check status"}
        </button>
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
