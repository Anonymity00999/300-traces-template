import type { CopyLocale } from "./page-copy";
import { localRead, localWrite } from "./reader-storage";

export type Delivery = {
  code: string;
  queuedAt: string;
  state: "queued" | "sent" | "failed";
  receivedAt?: string;
};

const lastFeedback = "300-traces-recent-feedback-v1";

// The device remembers a short reference, never a copy of a delivered letter,
// the address, the star rating or the reader's pass.
export function lastDelivery(): Delivery | null {
  try {
    const item = JSON.parse(localRead(lastFeedback) || "null");
    if (!item || !/^[A-Z0-9]{8}$/.test(item.code) || !Number.isFinite(Date.parse(item.queuedAt))) return null;
    if (item.state === "queued" || item.state === "failed") return item;
    if (item.state === "sent" && Number.isFinite(Date.parse(item.receivedAt))) return item;
  } catch {
    // A malformed local receipt must not prevent a new submission.
  }
  return null;
}

export function saveDelivery(next: Delivery) {
  const previous = lastDelivery();
  // A delayed retry must not replace the receipt for a more recent letter.
  if (
    previous &&
    (previous.queuedAt > next.queuedAt ||
      (previous.code === next.code && previous.queuedAt === next.queuedAt && previous.state === "sent"))
  ) {
    return previous;
  }
  localWrite(lastFeedback, JSON.stringify(next));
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

export function ReceiptDetails({
  code,
  receivedAt,
  locale,
}: {
  code: string;
  receivedAt: string;
  locale: CopyLocale;
}) {
  const zh = locale === "zh";
  const time = new Date(receivedAt);
  return (
    <span className="delivery-details">
      <span>
        {zh ? "回执号" : "Receipt"} <bdi>{code}</bdi>
      </span>
      <time dateTime={receivedAt}>
        {time.toLocaleString(zh ? "zh-CN" : "en-AU", { dateStyle: "medium", timeStyle: "short" })}
      </time>
    </span>
  );
}
