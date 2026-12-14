import { useState } from "react";
import type { CopyLocale } from "./page-copy";
import { localRead, localWrite } from "./reader-storage";
import { legacyDelivery, ownsLegacyLetters } from "./feedback-keys";

export type Delivery = {
  code: string;
  queuedAt: string;
  state: "queued" | "sent" | "failed";
  receivedAt?: string;
};

export const deliveryStorage = (pass: string) =>
  pass ? "300-traces-recent-feedback-v2:" + pass : legacyDelivery;

// Store the short reference separately from the letter, contact details and tracking credentials.
export function lastDelivery(pass: string): Delivery | null {
  try {
    const item = JSON.parse(
      localRead(deliveryStorage(pass)) || (ownsLegacyLetters(pass) && localRead(legacyDelivery)) || "null",
    );
    if (!item || !/^[A-Z0-9]{8}$/.test(item.code) || !Number.isFinite(Date.parse(item.queuedAt))) return null;
    if (item.state === "queued" || item.state === "failed") return item;
    if (item.state === "sent" && Number.isFinite(Date.parse(item.receivedAt))) return item;
  } catch {
    // A malformed local receipt must not prevent a new submission.
  }
  return null;
}

export function saveDelivery(next: Delivery, pass: string) {
  const previous = lastDelivery(pass);
  // A delayed retry must not replace the receipt for a more recent letter.
  if (
    previous &&
    (previous.queuedAt > next.queuedAt ||
      (previous.code === next.code && previous.queuedAt === next.queuedAt && previous.state === "sent"))
  ) {
    return previous;
  }
  localWrite(deliveryStorage(pass), JSON.stringify(next));
  return next;
}

export function ReceiptMark({ pending = false }: { pending?: boolean }) {
  return (
    <svg
      className="delivery-mark"
      width="38"
      height="38"
      viewBox="0 0 40 40"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="20" cy="20" r="18" />
      <path d={pending ? "M20 10v11l6 3" : "m11 20 6 6 12-13"} />
    </svg>
  );
}

export function ReceiptDetails({ receivedAt, locale }: { receivedAt: string; locale: CopyLocale }) {
  return (
    <span className="delivery-details">
      <time dateTime={receivedAt}>
        {new Date(receivedAt).toLocaleString(locale === "zh" ? "zh-CN" : "en-AU", { dateStyle: "medium", timeStyle: "medium" })}
      </time>
    </span>
  );
}

export async function copyReceiptCode(pass: string) {
  try {
    await navigator.clipboard.writeText(pass);
    return true;
  } catch {
    return false;
  }
}

// The full pass is private. Keep it out of receipt screenshots by default.
export function ReceiptCopy({ pass, locale }: { pass: string; locale: CopyLocale }) {
  const [result, setResult] = useState<"copied" | "manual">();
  const zh = locale === "zh";
  return (
    <div className="receipt-copy">
      <button type="button" className="quiet-link" disabled={!pass}
        onClick={async () => setResult(await copyReceiptCode(pass) ? "copied" : "manual")}>
        {zh ? "复制回执码" : "Copy receipt code"}
      </button>
      <span role="status" aria-live="polite">
        {result === "copied" && (zh ? "已复制，请私下保存。" : "Copied. Keep it private.")}
        {result === "manual" && <>{zh ? "请手动复制，私下保存。" : "Copy this code and keep it private."}<code dir="ltr" translate="no">{pass}</code></>}
      </span>
    </div>
  );
}
