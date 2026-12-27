import { copyReceiptCode } from "./receipt";
import { LetterProgress } from "./letter-progress";
import { ContributionProgress, type ContributionMode } from "./contributions";
import { FilmPostLink } from "./film-invitation";
import { recordActivity } from "./reader-activity";
import { useRef, useState, useEffect } from "react";
import type { CopyLocale as Locale, PageCopy } from "./page-copy";
import type { RefObject } from "react";
import { AccessibilityControls, useModalDialog } from "./accessibility";
import type { TimeGesture } from "./reader-clock";
import { localWrite, PASSPORT_SEEN_KEY } from "./reader-storage";

const PUBLIC_ARCHIVE_URL = import.meta.env.VITE_PUBLIC_ARCHIVE_URL || "";
type HeaderProps = {
  locale: Locale;
  t: PageCopy;
  setLocale: (locale: Locale) => void;
  triggerTimeGesture: (g: TimeGesture) => void;
  setNotice: (s: string) => void;
  passport: string;
  restorePass: (key: string) => Promise<boolean>;
  cancelRestore: () => void;
  ensurePass: () => Promise<boolean>;
  openDownloads: () => void;
  historyTransfer: React.ReactNode;
  deliveryStatus?: "queued" | "sent" | "failed";
  showContribution: boolean;
  openContribution: (mode: ContributionMode) => void;
  feedbackTriggerRef: RefObject<HTMLButtonElement | null>;
  openFeedback: () => void;
  showWitnessForm: boolean;
};
export function ReaderHeader({
  locale,
  t,
  setLocale,
  triggerTimeGesture,
  setNotice,
  passport,
  restorePass,
  cancelRestore,
  ensurePass,
  openDownloads,
  historyTransfer,
  deliveryStatus,
  feedbackTriggerRef,
  openFeedback,
  showWitnessForm,
  showContribution,
  openContribution,
}: HeaderProps) {
  const [showPassport, setShowPassport] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [showInstruction, setShowInstruction] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrError, setQrError] = useState(false);
  const [passStatus, setPassStatus] = useState<string | null>(null);
  const [passBusy, setPassBusy] = useState<"copy" | "restore" | null>(null);
  const passRequest = useRef(0);
  const zh = locale === "zh";
  const [restoreValue, setRestoreValue] = useState("");
  const toolsRef = useRef<HTMLDetailsElement>(null);
  // While a dialog owns focus, keep its menu trigger available for the return trip.
  useEffect(() => {
    const dismiss = (event: Event) => {
      const menu = toolsRef.current;
      if (!menu?.open || menu.closest("[inert]") || !(event.target instanceof Node)) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      if (!menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, []);
  const passportDialogRef = useRef<HTMLElement>(null);
  const qrDialogRef = useRef<HTMLElement>(null);
  const instructionDialogRef = useRef<HTMLElement>(null);
  useModalDialog(passportDialogRef, showPassport, closePassport);
  useModalDialog(qrDialogRef, showQr, () => setShowQr(false));
  useModalDialog(instructionDialogRef, showInstruction, () => setShowInstruction(false));
  useEffect(() => {
    if (!showQr) return;
    setQrDataUrl("");
    setQrError(false);
    const currentUrl = new URL(window.location.href);
    currentUrl.search = "";
    currentUrl.hash = "";
    const target = PUBLIC_ARCHIVE_URL || currentUrl.toString();
    void import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(target, {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 720,
          color: { dark: "#262321", light: "#f8f5ef" },
        }),
      )
      .then(setQrDataUrl)
      .catch(() => setQrError(true));
  }, [showQr]);
  function cancelPassRequest() {
    ++passRequest.current;
    cancelRestore();
    setPassBusy(null);
    setPassStatus(null);
  }
  function closePassport() {
    cancelPassRequest();
    setShowPassport(false);
    setRestoreValue("");
  }
  async function restore() {
    if (passBusy) return;
    const attempt = ++passRequest.current;
    setPassBusy("restore");
    setPassStatus(null);
    const restored = await restorePass(restoreValue.trim());
    if (attempt !== passRequest.current) return;
    setPassBusy(null);
    if (!restored) {
      setPassStatus(t.restoreError);
      return;
    }
    closePassport();
    setNotice(t.restored);
    triggerTimeGesture("restore");
  }
  async function copyPassport() {
    if (passBusy || !passport) return;
    const attempt = ++passRequest.current;
    setPassBusy("copy");
    setPassStatus(null);
    // Clipboard access needs the original gesture. Don't wait for the network first.
    const [copied, available] = await Promise.all([copyReceiptCode(passport), ensurePass()]);
    if (attempt !== passRequest.current) return;
    setPassBusy(null);
    if (copied) {
      localWrite(PASSPORT_SEEN_KEY, "yes");
      triggerTimeGesture("restore");
    }
    const syncNote = zh
      ? "暂时无法确认这个码能否在别处使用，请联网后再试。"
      : "We couldn’t confirm that this code works on other devices. Try again when you’re online.";
    const result = copied ? t.copied : t.copyError;
    setPassStatus(available ? result : result + (zh && copied ? "。" : " ") + syncNote);
  }
  function downloadQr() {
    if (!qrDataUrl) return;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = "300-traces-on-site-qr.png";
    link.click();
  }
  return (
    <>
      <header className="site-header">
        <span className="wordmark" aria-label={t.archive}>
          <span className="wordmark-mark" aria-hidden="true">
            ◌
          </span>
          <span>{t.archive}</span>
        </span>
        <div className="header-tools">
          <button
            className="language-switch"
            type="button"
            onClick={() => {
              triggerTimeGesture("language");
              setLocale(locale === "zh" ? "en" : "zh");
            }}
          >
            {locale === "zh" ? "EN" : "中文"}
          </button>
          <AccessibilityControls locale={locale} />
          <details
            className="reader-tools"
            ref={toolsRef}
            onKeyDown={(event) => {
              if (
                event.key === "Escape" &&
                event.currentTarget.open &&
                !event.currentTarget.closest("[inert]")
              ) {
                event.preventDefault();
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary aria-label={locale === "zh" ? "菜单" : "Menu"}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="24"
                height="24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
              >
                <path d="M1 8h22M1 16h22" />
              </svg>
            </summary>
            <div className="reader-tools-panel">
              <button
                className="quiet-link"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={showPassport}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  triggerTimeGesture("restore");
                  setNotice("");
                  setPassStatus(null);
                  setShowPassport(true);
                }}
              >
                {t.device}
              </button>
              <button
                className="quiet-link"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={showInstruction}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  setShowInstruction(true);
                }}
              >
                {locale === "zh" ? "指令" : "Instruction"}
              </button>
              <button
                className="quiet-link"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={showContribution}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  openContribution("story");
                }}
              >
                {locale === "zh" ? "投稿" : "Contribute"}
              </button>
              <button
                className="quiet-link"
                type="button"
                aria-haspopup="dialog"
                aria-expanded={showQr}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  triggerTimeGesture("encounter");
                  setShowQr(true);
                }}
              >
                {t.qr}
              </button>
              <button
                className="feedback-header-entry"
                ref={feedbackTriggerRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={showWitnessForm}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  openFeedback();
                }}
              >
                {locale === "zh" ? "反馈" : "Feedback"}
                {deliveryStatus && (
                  <span className="delivery-badge" data-status={deliveryStatus} aria-hidden="true">
                    {deliveryStatus === "sent" ? "✓" : deliveryStatus === "queued" ? "…" : "!"}
                  </span>
                )}
              </button>
            </div>
          </details>
        </div>
      </header>

      {showPassport && (
        <div className="dialog-backdrop" role="presentation">
          <section
            className="passport-dialog"
            ref={passportDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="passport-title"
            aria-describedby="passport-intro"
          >
            <button className="dialog-close" onClick={closePassport} type="button" aria-label={t.dialogClose}>
              ×
            </button>
            <h2 id="passport-title">{t.passportTitle}</h2>
            <div className="passport-code-row">
              <code dir="ltr" translate="no">{passport}</code>
              <button
                className="read-button"
                type="button"
                onClick={copyPassport}
                disabled={!!passBusy || !passport}
              >
                {passBusy === "copy" ? (zh ? "正在复制…" : "Copying…") : t.copy}
              </button>
            </div>
            {passStatus && (
              <p className="dialog-feedback" role="status" aria-atomic="true">
                {passStatus}
              </p>
            )}
            <p id="passport-intro">{t.passportIntro}</p>
            <details className="passport-group passport-recovery" inert={passBusy === "copy"}>
              <summary>{zh ? "用旧码恢复足迹" : "Restore with a saved code"}</summary>
              <div className="passport-group-body">
                <label>
                  {t.restoreLabel}
                  <input
                    aria-describedby="passport-switch-note"
                    type="password"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={100}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.nativeEvent.isComposing) void restore();
                    }}
                    value={restoreValue}
                    onChange={(event) => {
                      cancelPassRequest();
                      setRestoreValue(event.target.value);
                    }}
                  />
                </label>
                <small id="passport-switch-note" className="passport-retention">
                  {zh ? "切换回执码不会合并足迹。" : "Switching codes keeps the two histories separate."}
                </small>
                <button className="open-button" type="button" onClick={restore} disabled={!!passBusy}>
                  {passBusy === "restore" ? (zh ? "正在取回…" : "Restoring…") : t.restoreButton}
                </button>
              </div>
            </details>
            <details className="passport-group" inert={passBusy !== null}>
              <summary>{zh ? "备份与导入" : "Backup and import"}</summary>
              <div className="passport-group-body">
                <small className="passport-retention" id="passport-retention">
                  {t.passportRetention}
                </small>
                <div inert={passBusy !== null}>{historyTransfer}</div>
                <button type="button" className="passport-backup" onClick={() => {
                  closePassport();
                  openDownloads();
                }}>
                  {t.passportBackup}
                </button>
              </div>
            </details>
            <div className="receipt-progress" inert={passBusy !== null}>
              <LetterProgress key={"letters-" + passport} locale={locale} pass={passport} label={zh ? "查看与补充反馈" : "Review or update feedback"} />
              <ContributionProgress key={"posts-" + passport} locale={locale} participantKey={passport} />
            </div>
          </section>
        </div>
      )}
      {showQr && (
        <div className="dialog-backdrop" role="presentation">
          <section
            className="qr-dialog"
            ref={qrDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-title"
          >
            <button
              className="dialog-close"
              onClick={() => setShowQr(false)}
              type="button"
              aria-label={t.dialogClose}
            >
              ×
            </button>
            <p className="eyebrow">{t.qr}</p>
            <h2 id="qr-title">{t.qrTitle}</h2>
            {qrDataUrl ? (
              <img
                className="qr-code"
                src={qrDataUrl}
                alt={locale === "zh" ? "阅读档案二维码" : "QR code for the reading archive"}
              />
            ) : (
              <div className="qr-loading" role="status" aria-busy={!qrError}>
                {qrError ? t.qrError : t.qrPreparing}
              </div>
            )}
            {qrDataUrl && (
              <button className="read-button" type="button" onClick={downloadQr}>
                {t.qrDownload}
              </button>
            )}
          </section>
        </div>
      )}
      {showInstruction && (
        <div
          className="dialog-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowInstruction(false);
          }}
        >
          <section
            className="passport-dialog instruction-dialog"
            ref={instructionDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="instruction-title"
          >
            <button
              className="dialog-close"
              onClick={() => setShowInstruction(false)}
              type="button"
              aria-label={t.dialogClose}
            >
              ×
            </button>
            <h2 id="instruction-title">{zh ? "指令" : "Instruction"}</h2>
            <p className="film-invitation">{t.filmInvitation}</p>
            <FilmPostLink locale={locale} />
            <button className="quiet-dialog-button share-film" type="button"
              onClick={() => { setShowInstruction(false); openContribution("film"); }}>
              {zh ? "留下我们一起看的电影" : "Share the film you watched together"}
            </button>
            <a className="quiet-dialog-button" href="/instruction-library" onClick={() => recordActivity({ kind: "instructions-open" })}>
              {locale === "zh" ? "前往指令库" : "Open the instruction library"}
            </a>
          </section>
        </div>
      )}
    </>
  );
}
