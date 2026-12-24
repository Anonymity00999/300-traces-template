import { useEffect, useRef, useState } from "react";
import { downloadHistoryBackup, type ReaderExportInput } from "./reader-export";
import { previewHistory, type HistoryPreview, type HistoryProgress } from "./history-import";
import { readHistoryText } from "./history-readable";
import type { SyncState } from "./use-reading-progress";

const maxBytes = 5 * 1024 * 1024;
const accept = ".json,.txt,.md,.csv,.html";
type Result = { kind: "error" | "success" | "duplicate" | "backup"; text: string };

async function readFile(file: File) {
  if (!file.size) throw Error("empty");
  if (file.size > maxBytes) throw Error("large");
  const extension = file.name.split(".").pop()?.toLowerCase();
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  if (extension === "json") return JSON.parse(raw);
  if (extension === "txt" || extension === "md" || extension === "csv" || extension === "html")
    return readHistoryText(raw, extension);
  throw Error("invalid");
}

function fileError(reason: unknown, zh: boolean) {
  if (reason instanceof DOMException && ["NotReadableError", "NotFoundError", "SecurityError"].includes(reason.name)) {
    return zh
      ? "浏览器无法读取文件。请确认文件已下载到本机，再重新选择。原有足迹已保留。"
      : "Your browser couldn’t read this file. Make sure it’s saved on this device, then select it again. Your history is unchanged.";
  }
  switch (reason instanceof Error ? reason.message : "") {
    case "empty":
      return zh ? "没有可导入的足迹。" : "There’s no reading history in this file.";
    case "large":
      return zh ? "文件超过 5 MB，请选择较小的备份。" : "Choose a backup of 5 MB or less.";
    case "capacity":
      return zh
        ? "合并后记录过多，已保留原有足迹。"
        : "Too many records to merge. Your history hasn’t changed.";
    default:
      return zh
        ? "无法识别这个文件。请选择本站导出的 JSON、TXT、HTML、CSV 或 Markdown 文件。"
        : "Choose a JSON, TXT, HTML, CSV or Markdown file exported from 300 Traces.";
  }
}

export function HistoryTransfer({
  input,
  apply,
  syncState,
}: {
  input: ReaderExportInput;
  apply: (passport: string, progress: HistoryProgress) => boolean;
  syncState: SyncState;
}) {
  const zh = input.locale === "zh";
  const file = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const previewBox = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState<HistoryPreview>();
  const [result, setResult] = useState<Result>();
  const title = zh ? "导入足迹" : "Import history";
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  useEffect(() => {
    if (preview) previewBox.current?.focus();
  }, [preview]);

  function backup() {
    try {
      downloadHistoryBackup(input);
      setResult({
        kind: "backup",
        text: zh
          ? "已开始下载 JSON 足迹备份，不含回执码、投稿或反馈。"
          : "Your JSON backup is downloading. It leaves out your receipt code, submissions and feedback.",
      });
    } catch (err) {
      const empty = err instanceof Error && err.message === "empty";
      setResult({
        kind: "error",
        text: empty
          ? zh
            ? "还没有可备份的足迹。"
            : "No reading history to back up yet."
          : zh
            ? "下载未能开始，请再试一次。"
            : "Couldn’t start the download. Please try again.",
      });
    }
  }

  async function select(selected: File) {
    const ticket = ++request.current;
    setReading(true);
    setResult(undefined);
    setPreview(undefined);
    try {
      const data = await readFile(selected);
      if (ticket !== request.current) return;
      const summary = previewHistory(data, input);
      if (summary.changed) setPreview(summary);
      else
        setResult({
          kind: "duplicate",
          text: zh
            ? "可识别的足迹都已在这里，无需重复导入。"
            : "All recognised entries are already in your history.",
        });
    } catch (error) {
      if (ticket === request.current) setResult({ kind: "error", text: fileError(error, zh) });
    } finally {
      if (ticket === request.current) setReading(false);
    }
  }

  function finish(confirm: boolean) {
    if (!preview) return;
    if (confirm) {
      const saved = apply(input.passport, preview.progress);
      setResult(
        saved
          ? { kind: "success", text: zh ? "足迹已合并到此浏览器。" : "History saved in this browser." }
          : {
              kind: "error",
              text: zh
                ? "没有导入。请核对当前回执码和浏览器存储后重试。"
                : "Nothing imported. Check your current receipt code and browser storage, then try again.",
            },
      );
    }
    setPreview(undefined);
    choose.current?.focus({ preventScroll: true });
  }

  return (
    <div className="history-transfer">
      <div className="history-tools">
        <button
          type="button"
          className="history-backup"
          onClick={backup}
          disabled={!input.passport || reading}
        >
          <span aria-hidden="true">↓</span> {zh ? "备份足迹" : "Back up history"}
        </button>
        <button
          type="button"
          ref={choose}
          className="history-choose"
          onClick={() => file.current?.click()}
          disabled={!input.passport || reading}
        >
          <span aria-hidden="true">↑</span> {reading ? (zh ? "正在读取…" : "Reading file…") : title}
        </button>
        <input
          ref={file}
          type="file"
          hidden
          tabIndex={-1}
          accept={accept}
          aria-label={title}
          onChange={(e) => {
            const selected = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (selected) void select(selected);
          }}
        />
      </div>
      {preview && (
        <div
          className="history-preview"
          role="group"
          tabIndex={-1}
          ref={previewBox}
          aria-label={zh ? "导入预览" : "Import preview"}
        >
          <strong>
            {zh
              ? `新增 ${preview.added} 条，更新 ${preview.updated} 条`
              : `${preview.added} new · ${preview.updated} updated`}
          </strong>
          {!!preview.skipped && (
            <span>
              {zh
                ? `将跳过 ${preview.skipped} 条无法识别的记录。`
                : preview.skipped === 1
                  ? "One unrecognised entry will be skipped."
                  : `${preview.skipped} unrecognised entries will be skipped.`}
            </span>
          )}
          <span>
            {zh
              ? "确认后，只把足迹合并到当前回执码下，联网后会尝试同步。文件里的回执码、投稿和反馈都不会导入。"
              : "We’ll merge these entries with your current history and try to sync when you’re online. We’ll skip any code, submissions or feedback in the file."}
          </span>
          <div className="history-tools">
            <button type="button" className="history-confirm" onClick={() => finish(true)}>
              {zh ? "确认合并" : "Merge history"}
            </button>
            <button type="button" className="history-cancel" onClick={() => finish(false)}>
              {zh ? "取消" : "Cancel"}
            </button>
          </div>
        </div>
      )}
      {result && (
        <div
          className="history-result"
          data-kind={result.kind}
          role={result.kind === "error" ? "alert" : "status"}
          aria-atomic="true"
        >
          {result.text}
          {result.kind === "success" && (
            <span>
              {" "}
              {syncState === "synced"
                ? input.t.cloudSynced
                : syncState === "waiting"
                  ? input.t.cloudWaiting
                  : syncState === "syncing"
                    ? input.t.cloudSyncing
                    : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
