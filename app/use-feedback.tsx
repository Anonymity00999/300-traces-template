import {
  queueLetter,
  isLetterKey,
  rememberLetter,
  retainLegacyLetters,
  ownsLegacyLetters,
  type LetterKey,
} from "./feedback-keys";
import { LetterProgress } from "./letter-progress";
import { receiptCode } from "./record-id";
import { CONTACT_EMAIL } from "./project-contact";
import { recordActivity } from "./reader-activity";
import {
  ReceiptCopy,
  ReceiptDetails,
  ReceiptMark,
  deliveryStorage,
  lastDelivery,
  saveDelivery,
  type Delivery,
} from "./receipt";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useModalDialog } from "./accessibility";
import { archiveRequest } from "./archive-service";
import type { CopyLocale, PageCopy } from "./page-copy";
import type { TimeGesture } from "./reader-clock";
import {
  flushQueuedSubmissions,
  removeQueuedSubmission,
  retryableResponse,
  withSubmissionId,
  type QueuedSubmission,
  type SubmissionBody,
} from "./submission-queue";

type FeedbackProps = {
  passport: string;
  locale: CopyLocale;
  t: PageCopy;
  setNotice: (message: string) => void;
  confirmPass: (pass: string) => void;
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
  if (record.path !== feedbackPath || !response.ok) return { response };
  // A 202 acknowledgement or an unrelated 200 is not evidence of delivery.
  if (response.status === 202) return { response: new Response(null, { status: 400 }) };
  const data = await response.json();
  if (
    (response.status !== 200 && response.status !== 201) ||
    data?.ok !== true ||
    data.id !== record.id ||
    typeof data.createdAt !== "string" ||
    !Number.isFinite(Date.parse(data.createdAt))
  ) {
    throw new Error("Feedback receipt missing");
  }
  const letter =
    data.trackable === true && isLetterKey(record.body.receiptKey)
      ? { key: record.body.receiptKey, code: receiptCode(record.id), receivedAt: data.createdAt as string }
      : undefined;
  return { response, receivedAt: data.createdAt as string, letter };
}

function useDelivery(pass: string, confirmPass: FeedbackProps["confirmPass"]) {
  const activePass = useRef(pass);
  const confirm = useRef(confirmPass);
  const [latest, setLatest] = useState<Delivery | null>(null);
  useEffect(() => {
    activePass.current = pass;
    confirm.current = confirmPass;
    retainLegacyLetters(pass);
    setLatest(pass ? lastDelivery(pass) : null);
  }, [pass, confirmPass]);
  const retrying = useRef(false);
  const posting = useRef(false);
  const retryRef = useRef<() => void>(() => {});
  const deferRef = useRef<() => void>(() => {});

  const recordDelivery = useCallback(
    (record: QueuedSubmission, state: Delivery["state"], receivedAt?: string, letter?: LetterKey) => {
      // A delayed retry can run in another tab, after the reader has changed pass.
      // A legacy queued submission has no verifiable owner for export.
      const owner = record.feedbackOwner ?? "";
      if (letter) rememberLetter(letter, owner);
      const result = { code: receiptCode(record.id), queuedAt: record.createdAt, state, receivedAt };
      const saved = saveDelivery(result, owner);
      if (owner === activePass.current || (!owner && ownsLegacyLetters(activePass.current))) setLatest(saved);
      if (state === "sent" && receivedAt && owner) {
        if (owner === activePass.current && record.body.participantKey === owner) confirm.current(owner);
        recordActivity(
          {
            kind: "feedback",
            receipt: result.code,
            rating: Number(record.body.rating),
            status: "received",
            at: receivedAt,
          },
          owner,
        );
      }
      return result;
    },
    [],
  );

  // IndexedDB unavailable, a full disk or an aborted transaction must leave the draft editable.
  async function deliver(body: SubmissionBody) {
    posting.current = true;
    try {
      const record = await queueLetter(feedbackPath, body, pass).catch(() => null);
      if (!record) return null;
      const reply = navigator.onLine ? await sendRecord(record).catch(() => null) : null;
      if (!reply || retryableResponse(reply.response)) {
        deferRef.current();
        return recordDelivery(record, "queued");
      }
      const result = recordDelivery(
        record,
        reply.receivedAt ? "sent" : "failed",
        reply.receivedAt,
        reply.letter,
      );
      // Cleanup can safely retry with the same ID if the transaction was interrupted.
      await removeQueuedSubmission(record.id).catch(() => undefined);
      return result;
    } finally {
      posting.current = false;
    }
  }

  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    let attempts = 0;
    const defer = () => {
      if (!live || !navigator.onLine || timer !== undefined || attempts >= 4) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        if (!document.hidden) void retry();
      }, 45_000 * 2 ** attempts++);
    };
    const retry = async () => {
      if (!live || !navigator.onLine || retrying.current) return;
      if (posting.current) return defer();
      window.clearTimeout(timer);
      timer = undefined;
      retrying.current = true;
      try {
        const result = await flushQueuedSubmissions(async (record) => {
          const { response, receivedAt, letter } = await sendRecord(record);
          if (record.path === feedbackPath && !retryableResponse(response)) {
            recordDelivery(record, receivedAt ? "sent" : "failed", receivedAt, letter);
          }
          return response;
        });
        if (result.retrying) defer();
        else attempts = 0;
      } catch {
        /* A blocked local store should not trigger a permanent poll. */
      } finally {
        retrying.current = false;
      }
    };
    const syncOtherTab = (event: StorageEvent) => {
      const owner = activePass.current;
      if (owner && (!event.key || event.key === deliveryStorage(owner))) setLatest(lastDelivery(owner));
    };
    const resume = () => {
      attempts = 0;
      void retry();
    };
    const onReturn = () => {
      if (!document.hidden && timer === undefined && attempts > 0 && attempts < 4) void retry();
    };
    retryRef.current = resume;
    deferRef.current = () => { attempts = 0; defer(); };
    void retry();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("storage", syncOtherTab);
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("storage", syncOtherTab);
    };
  }, [recordDelivery]);
  return { latest, deliver, pass, retry: () => retryRef.current() };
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
  delivery,
}: Pick<FeedbackProps, "locale" | "t"> & { onClose: () => void; delivery: ReturnType<typeof useDelivery> }) {
  const [current, setCurrent] = useState<Delivery | null>(null);
  const { latest } = delivery;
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
  useEffect(() => {
    if (
      state === "queued" &&
      latest &&
      latest.code === current?.code &&
      latest.queuedAt === current.queuedAt
    ) {
      setCurrent(latest);
      setState(latest.state);
    }
  }, [latest, current, state]);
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
      const result = await delivery.deliver(Object.fromEntries(new FormData(form)));
      if (!form.isConnected) return;
      setCurrent(result);
      setState(result?.state ?? "unsaved");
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
            <ReceiptMark pending={state === "queued"} />
            <div>
              <h2 id="feedback-dialog-title">{state === "sent" ? t.sent : t.queuedTitle}</h2>
              {state === "queued" && (
                <>
                  <p>{t.queued}</p>
                  <button type="button" className="quiet-link" onClick={delivery.retry}>
                    {zh ? "重试发送" : "Retry sending"}
                  </button>
                </>
              )}
              {state === "sent" && current?.receivedAt && (
                <>
                  <ReceiptDetails receivedAt={current.receivedAt} locale={locale} />
                  <ReceiptCopy pass={delivery.pass} locale={locale} />
                </>
              )}
              <button ref={receiptButton} className="read-button" type="button" onClick={onClose}>
                {zh ? "回到档案" : "Return to the archive"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <h2 id="feedback-dialog-title">{t.participationReference}</h2>
            {latest && !failed && !sending && (
              <div className="delivery-history" role="status">
                {latest.state === "sent" && latest.receivedAt ? (
                  <>
                    <span>
                      {zh
                        ? "✓ 本机上次反馈已收到"
                        : "✓ We received the last message you sent from this device."}
                    </span>
                    <ReceiptDetails receivedAt={latest.receivedAt} locale={locale} />
                  </>
                ) : latest.state === "queued" ? (
                  <>
                    {t.queuedTitle}{" "}
                    <button type="button" className="quiet-link" onClick={delivery.retry}>
                      {zh ? "重试发送" : "Retry sending"}
                    </button>
                  </>
                ) : zh ? (
                  "上次反馈未送达，请重新提交。"
                ) : (
                  "Your last message didn’t go through. Please try again."
                )}
              </div>
            )}
            <LetterProgress locale={locale} pass={delivery.pass} />
            <form className="reference-form contribution-form" onSubmit={submit} aria-busy={sending}>
              {t.submitIntro && <p>{t.submitIntro}</p>}
              <FeedbackRating rating={rating} label={t.feedbackRating} locale={locale} onChange={setRating} />
              <FeedbackFields t={t} locale={locale} />
              {t.consent && <p className="consent-note">{t.consent}</p>}
              {failed && (
                <p ref={errorRef} className="dialog-feedback" role="alert" tabIndex={-1} aria-atomic="true">
                  {state === "unsaved"
                    ? zh
                      ? "反馈未保存。请保持页面打开，再试一次。"
                      : "Your feedback wasn’t saved. Keep this page open and try again."
                    : t.error}
                </p>
              )}
              <button className="submit-button" type="submit" disabled={!delivery.pass || !rating || sending}>
                {sending ? t.sending : t.send}
              </button>
            </form>
          </>
        )}
        <p className="feedback-mail">
          {zh ? "也可以直接来信" : "Or email us"} <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </section>
    </div>
  );
}

export function useFeedback(props: FeedbackProps) {
  const [showWitnessForm, setOpen] = useState(false);
  const feedbackTriggerRef = useRef<HTMLButtonElement>(null);
  const delivery = useDelivery(props.passport, props.confirmPass);
  function openFeedback() {
    props.triggerTimeGesture("offer");
    props.setNotice("");
    setOpen(true);
  }
  const feedbackDialog = showWitnessForm && (
    <FeedbackDialog
      key={props.passport}
      delivery={delivery}
      locale={props.locale}
      t={props.t}
      onClose={() => setOpen(false)}
    />
  );
  return {
    feedbackTriggerRef,
    openFeedback,
    feedbackDialog,
    showWitnessForm,
    deliveryStatus: delivery.latest?.state,
  };
}
