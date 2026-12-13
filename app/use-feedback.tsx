import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useModalDialog } from "./accessibility";
import { archiveRequest } from "./archive-service";
import type { CopyLocale, PageCopy } from "./page-copy";
import type { TimeGesture } from "./reader-clock";
import {
  flushQueuedSubmissions,
  queueSubmission,
  removeQueuedSubmission,
  retryableResponse,
  withSubmissionId,
  type QueuedSubmission,
  type SubmissionBody,
} from "./submission-queue";

type FeedbackProps = {
  locale: CopyLocale;
  t: PageCopy;
  setNotice: (message: string) => void;
  triggerTimeGesture: (gesture: TimeGesture) => void;
};

const feedbackPath = "/api/guestbook";
type FeedbackState = "editing" | "sending" | "failed" | "unsaved" | "sent" | "queued";

async function sendRecord(record: QueuedSubmission) {
  const response = await archiveRequest(
    record.path,
    withSubmissionId(record.id, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(record.body),
    }),
  );
  if (record.path === feedbackPath && response.ok && (await response.json())?.ok !== true) {
    throw new Error("Feedback receipt missing");
  }
  return response;
}

// Keep the original submission ID across network retries. Feedback is private and
// deliberately excluded from the reader's exported witness history.
async function deliverFeedback(body: SubmissionBody) {
  // IndexedDB unavailable, a full disk or an aborted transaction must leave the draft editable.
  const record = await queueSubmission(feedbackPath, body).catch(() => null);
  if (!record) return "unsaved";
  const response = await sendRecord(record).catch(() => null);
  if (!response || retryableResponse(response)) return { pendingId: record.id };
  await removeQueuedSubmission(record.id).catch(() => {
    // A later cleanup can retry with the same ID. Keep the server's receipt authoritative.
  });
  return response.ok ? "sent" : "failed";
}

function useQueueRetry() {
  // A retry may finish while the original receipt is still on screen.
  const receipt = useRef<{ id: string; confirm: () => void } | null>(null);
  useEffect(() => {
    let pending = false;
    const retry = async () => {
      if (pending) return;
      pending = true;
      try {
        await flushQueuedSubmissions(async (record) => {
          const response = await sendRecord(record);
          if (response.ok && receipt.current?.id === record.id) receipt.current.confirm();
          return response;
        });
      } catch {
        /* Leave unsent records in the queue until the next attempt. */
      } finally {
        pending = false;
      }
    };
    void retry();
    window.addEventListener("online", retry);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void retry();
    }, 45_000);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(timer);
    };
  }, []);
  return receipt;
}

function FeedbackRating({
  rating,
  label,
  locale,
  onChange,
}: {
  rating: number;
  label: string;
  locale: CopyLocale;
  onChange: (rating: number) => void;
}) {
  function move(event: KeyboardEvent<HTMLButtonElement>, star: number) {
    const targets: Record<string, number> = {
      Home: 1,
      End: 5,
      ArrowRight: (star % 5) + 1,
      ArrowDown: (star % 5) + 1,
      ArrowLeft: ((star + 3) % 5) + 1,
      ArrowUp: ((star + 3) % 5) + 1,
    };
    const next = targets[event.key];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-star="${next}"]`)?.focus();
  }
  return (
    <div
      className="feedback-rating"
      role="radiogroup"
      aria-labelledby="feedback-rating-label"
      aria-required="true"
    >
      <span id="feedback-rating-label">{label}</span>
      <input type="hidden" name="rating" value={rating} />
      <div className="feedback-stars">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            className={star <= rating ? "is-selected" : ""}
            type="button"
            key={star}
            role="radio"
            data-star={star}
            tabIndex={star === (rating || 1) ? 0 : -1}
            onClick={() => onChange(star)}
            onKeyDown={(event) => move(event, star)}
            aria-label={locale === "zh" ? `${star} 星` : `${star} star${star === 1 ? "" : "s"}`}
            aria-checked={star === rating}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );
}

function FeedbackFields({ locale, t }: Pick<FeedbackProps, "locale" | "t">) {
  const [invalid, setInvalid] = useState(false);
  const optional = (
    <span className="feedback-field-optional">{locale === "zh" ? "（选填）" : "(optional)"}</span>
  );
  return (
    <>
      <label>
        <span className="feedback-field-heading">
          <span>{t.feedbackMessage}</span>
          {optional}
        </span>
        <textarea name="message" maxLength={1600} rows={4} />
      </label>
      <label>
        <span className="feedback-field-heading" id="feedback-contact-label">
          <span>{t.feedbackContact}</span>
          {optional}
        </span>
        <input
          type="email"
          autoComplete="email"
          name="contact"
          maxLength={240}
          aria-labelledby="feedback-contact-label"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "feedback-contact-error" : undefined}
          onInvalid={(event) => {
            event.preventDefault();
            setInvalid(true);
            event.currentTarget.focus();
          }}
          onChange={(event) => {
            if (event.currentTarget.validity.valid) setInvalid(false);
          }}
        />
        {invalid && (
          <p id="feedback-contact-error" role="alert">
            {locale === "zh" ? "请检查邮箱格式。" : "Please enter a valid email address."}
          </p>
        )}
      </label>
      <label className="honeypot" aria-hidden="true">
        Website
        <input name="website" tabIndex={-1} autoComplete="off" />
      </label>
    </>
  );
}

function FeedbackDialog({
  locale,
  t,
  onClose,
  receipt,
}: Pick<FeedbackProps, "locale" | "t"> & { onClose: () => void; receipt: ReturnType<typeof useQueueRetry> }) {
  const [rating, setRating] = useState(0);
  const [state, setState] = useState<FeedbackState>("editing");
  const dialog = useRef<HTMLElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const receiptButton = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const zh = locale === "zh";
  const failed = state === "failed" || state === "unsaved";
  const showReceipt = state === "sent" || state === "queued";
  const sending = state === "sending";

  useModalDialog(dialog, true, onClose);
  useEffect(() => () => { receipt.current = null; }, [receipt]);
  useEffect(() => {
    if (showReceipt) receiptButton.current?.focus();
    if (failed) errorRef.current?.focus();
  }, [showReceipt, failed]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!rating) {
      dialog.current?.querySelector<HTMLButtonElement>('[data-star="1"]')?.focus();
      return;
    }
    const form = event.currentTarget;
    submitting.current = true;
    setState("sending");
    try {
      const delivery = await deliverFeedback(Object.fromEntries(new FormData(form)));
      // A previous dialog can finish sending after the reader closed it and opened another.
      if (!form.isConnected) return;
      if (typeof delivery === "string") {
        setState(delivery);
      } else {
        receipt.current = { id: delivery.pendingId, confirm: () => setState("sent") };
        setState("queued");
      }
    } catch {
      if (form.isConnected) setState("failed");
    } finally {
      submitting.current = false;
    }
  }
  return (
    <div
      className="dialog-backdrop feedback-backdrop held-water-dialog"
      lang={zh ? "zh-CN" : "en"}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="feedback-dialog"
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-dialog-title"
      >
        <button className="dialog-close" onClick={onClose} type="button" aria-label={t.dialogClose}>
          ×
        </button>
        {showReceipt ? (
          <div className="feedback-received" role="status">
            <span aria-hidden="true">◌</span>
            <div>
              <h2 id="feedback-dialog-title">{state === "sent" ? t.sent : t.queuedTitle}</h2>
              {state === "queued" && <p>{t.queued}</p>}
              <button ref={receiptButton} className="read-button" type="button" onClick={onClose}>
                {zh ? "回到档案" : "Return to the archive"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="feedback-dialog-title">{t.participationReference}</h2>
            <form className="reference-form contribution-form" onSubmit={submit} aria-busy={sending}>
              {t.submitIntro && <p>{t.submitIntro}</p>}
              <FeedbackRating
                rating={rating}
                label={t.feedbackRating}
                locale={locale}
                onChange={setRating}
              />
              <FeedbackFields t={t} locale={locale} />
              {t.consent && <p className="consent-note">{t.consent}</p>}
              {failed && (
                <p
                  ref={errorRef}
                  className="dialog-feedback"
                  role="alert"
                  tabIndex={-1}
                  aria-atomic="true"
                >
                  {state === "unsaved"
                    ? zh
                      ? "反馈未保存。请保持页面打开，再试一次。"
                      : "Your feedback wasn’t saved. Keep this page open and try again."
                    : t.error}
                </p>
              )}
              <button className="submit-button" type="submit" disabled={!rating || sending}>
                {sending ? t.sending : t.send}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

export function useFeedback(props: FeedbackProps) {
  const [showWitnessForm, setOpen] = useState(false);
  const feedbackTriggerRef = useRef<HTMLButtonElement>(null);
  const receipt = useQueueRetry();
  function openFeedback() {
    props.triggerTimeGesture("offer");
    props.setNotice("");
    setOpen(true);
  }
  const feedbackDialog = showWitnessForm && (
    <FeedbackDialog receipt={receipt} locale={props.locale} t={props.t} onClose={() => setOpen(false)} />
  );
  return { feedbackTriggerRef, openFeedback, feedbackDialog, showWitnessForm };
}
