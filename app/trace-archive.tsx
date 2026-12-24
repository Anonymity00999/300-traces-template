import { recordActivity } from "./reader-activity";
"use client";

import { scrollToBlock } from "./browser-support.ts";
import { HistoryTransfer } from "./history-transfer";
import { ContributionDialog, type ContributionMode } from "./contributions";
import { useState, useEffect, useRef, useMemo, type CSSProperties } from "react";
import { resolvePageCopy, type CopyLocale } from "./page-copy";
import { IS_MAINLAND_BUILD } from "./archive-service";
import { normalizeContentOrder, type ManagedContentId } from "./data/site-settings";
import { contributionDateFromLocation } from "./contribution-logic";
import { revealedScratchFilm } from "./data/scratch-films";
import { localRead, localWrite, LOCALE_KEY, rememberLocalSubmission } from "./reader-storage";
import { SpatialGlass } from "./held-water";
import { ScratchFilmEntrance } from "./scratch-film";
import { useAccessibility, SkipLinks } from "./accessibility";
import { AmbientSoundButton, PeriodSoundSection } from "./period-sound";
import { MediaEntrance } from "./film-player";
import { filmForLocale, type FilmRoute } from "./media";
import { playedThrough } from "./media-end";
import { publicLinks, vimeoUrl, bilibiliVideoUrl } from "./reader-catalog";
import { formatPeriodDate, initialReaderLocale } from "./reader-labels";
import { StartupClock, TimeEchoView, RiverLayer, useReaderClock } from "./reader-clock";
import { dayLight, riverDepth } from "./water-light";
import { useArchiveData } from "./use-archive-data";
import { useReadingProgress } from "./use-reading-progress";
import { useFeedback } from "./use-feedback";
import { ReaderHeader } from "./reader-header";
import { PeriodSection, INITIAL_PERIOD_DATE } from "./period-section";
import { EncounterSection } from "./encounter-section";
import { AudienceSections } from "./audience-sections";
import { SecondarySection } from "./secondary-section";
import { ReadingSummary } from "./reading-summary";
import "./held-water.css";

// Preserve the reader's text and punctuation. Only the line breaks adapt.
const passageLines = [
  ["爱是恒久忍耐，", "又有恩慈；"],
  ["爱是不嫉妒；", "爱是不自夸，", "不张狂，"],
  ["不做害羞的事，", "不求自己的益处，"],
  ["不轻易发怒，", "不计算人的恶，"],
  ["不喜欢不义，", "只喜欢真理；"],
  ["凡事包容，", "凡事相信，", "凡事盼望，", "凡事忍耐。"],
];

function ClosingPassage() {
  return (
    <figure id="love-passage" className="love-passage" lang="zh-CN">
      <svg className="love-horizon" viewBox="0 0 180 46" aria-hidden="true" fill="none">
        <circle cx="90" cy="13" r="8.5" fill="#b16d43" />
        <g stroke="currentColor" strokeLinecap="round">
          <path d="M1 25 Q33 24 62 25 T114 25 T179 25" opacity=".55" />
          <path d="M37 29 Q53 28 67 29 M77 29 Q88 28 104 29 M111 29 H139" />
          <path d="M60 33 H82 M89 33 H119 M72 37 H101 M87 41 H94" opacity=".68" />
        </g>
      </svg>
      <blockquote>
        {passageLines.map(line => (
          <p key={line[0]}>{line.map(phrase => <span key={phrase}>{phrase}</span>)}</p>
        ))}
        <p className="love-closing">爱是永不止息。</p>
      </blockquote>
    </figure>
  );
}

export function TraceArchive() {
  const { reducedMotion } = useAccessibility();
  const { startupPhase, timeGesture, triggerTimeGesture } = useReaderClock(reducedMotion);
  const {
    allTraces,
    riverAuthors,
    publicEventEntries,
    contributions,
    filmNotes,
    contributionIds,
    atmosphere,
    siteSettings,
  } = useArchiveData();
  const {
    passport,
    localOpenings,
    readIds,
    readingTime,
    readSet,
    periodImageReadIds,
    periodArticleReadIds,
    setPeriodImageReadIds,
    setPeriodArticleReadIds,
    syncReady,
    syncState,
    syncNow,
    localStorageHydrated,
    restorePass,
    cancelRestore,
    ensurePass,
    confirmRegisteredPass,
    importHistory,
    markTraceRead,
    confirmPlayback,
    markContentRead,
    scratchResetAt,
    resetScratch,
    revealScratch,
  } = useReadingProgress(triggerTimeGesture);
  const [openingSection] = useState(() => {
    if (typeof window === "undefined") return;
    const hash = window.location.hash;
    if (hash === "#love-passage" || hash === "#period-events-heading") return hash.slice(1);
  });
  // Only the passage link overrides the saved language.
  const openPassage = openingSection === "love-passage";
  const [locale, setLocale] = useState(() => initialReaderLocale(localRead(LOCALE_KEY), openPassage));
  const [filmChoice, setFilmChoice] = useState<{ route: FilmRoute; load: boolean }>();
  const film = filmForLocale(locale, vimeoUrl, bilibiliVideoUrl, filmChoice?.route);
  const alternate = filmForLocale(locale, vimeoUrl, bilibiliVideoUrl, film.route === "vimeo" ? "bilibili" : "vimeo");
  const hasTraces = allTraces.length > 0;
  useEffect(() => {
    if (!openingSection || !hasTraces || startupPhase !== "done") return;
    if (window.location.hash !== "#" + openingSection) return;
    const target = document.getElementById(openingSection);
    const content = target?.closest(".archive-content");
    if (!target || !content) return;
    // Earlier sections may still be loading, especially when the startup clock
    // is skipped. Keep the link aligned only until the reader takes control.
    const align = () => scrollToBlock(target, openPassage ? "center" : "start");
    align();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(align);
    const events = ["pointerdown", "touchstart", "wheel", "keydown", "hashchange"];
    const timer = window.setTimeout(stop, 8000);
    function stop() {
      window.clearTimeout(timer);
      observer.disconnect();
      for (const type of events) window.removeEventListener(type, stop);
    }
    observer.observe(content);
    for (const type of events) {
      window.addEventListener(type, stop, { passive: true });
    }
    return stop;
  }, [openingSection, openPassage, hasTraces, startupPhase]);
  function chooseLocale(next: CopyLocale) {
    if (next === "en" && window.location.hash === "#love-passage") {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    setFilmChoice(undefined);
    recordActivity({ kind: "language", status: next }, passport);
    setLocale(next);
    localWrite(LOCALE_KEY, next);
  }
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = locale === "zh" ? "300条痕迹 · 阅读档案" : "300 Traces · Reading archive";
  }, [locale]);
  const t = useMemo(
    () => resolvePageCopy(locale, siteSettings[locale]),
    [locale, siteSettings],
  );
  const relatedLinks = useMemo(() => publicLinks(siteSettings.relatedLinks), [siteSettings.relatedLinks]);

  const [periodDate, setPeriodDate] = useState<string>(() =>
    typeof window === "undefined"
      ? INITIAL_PERIOD_DATE
      : contributionDateFromLocation(window.location.search) || INITIAL_PERIOD_DATE,
  );
  const depth = useMemo(() => riverDepth(allTraces, readSet), [allTraces, readSet]);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    document.documentElement.classList.toggle("is-cinema", cinemaMode);
    return () => document.documentElement.classList.remove("is-cinema");
  }, [cinemaMode]);
  const previousPeriodDate = useRef(periodDate);
  useEffect(() => {
    if (previousPeriodDate.current === periodDate) return;
    previousPeriodDate.current = periodDate;
    recordActivity({ kind: "date", id: periodDate }, passport);
    triggerTimeGesture("date");
  }, [periodDate, triggerTimeGesture]);
  const startupCaption = t.startup || (locale === "zh" ? "档案正在靠近…" : "The archive comes into view…");
  const contentOrder = normalizeContentOrder(siteSettings.contentOrder);
  const contentOrderIndex = (id: ManagedContentId) => contentOrder.indexOf(id);
  const { feedbackDialog, ...feedback } = useFeedback({
    confirmPass: confirmRegisteredPass,
    passport,
    locale,
    t,
    setNotice,
    triggerTimeGesture,
  });
  const openedScratchFilm = revealedScratchFilm(readSet, readingTime, scratchResetAt);
  const [contributionMode, openContribution] = useState<ContributionMode | null>(null);
  const [downloadRequest, setDownloadRequest] = useState(0);
  const labels = { locale, t };
  const history = {
    ...labels, passport, allTraces, readSet, readIds, readingTime, scratchResetAt,
    periodImageReadIds, periodArticleReadIds, relatedLinks, publicEventEntries, filmUrl: film.sourceUrl,
  };
  const historyTransfer = (
    <HistoryTransfer key={passport} input={history} apply={importHistory} syncState={syncState} />
  );

  if (!allTraces.length)
    return (
      <main className="archive-shell">
        <p className="eyebrow">300 traces</p>
        <p className="archive-note">{startupCaption}</p>
      </main>
    );
  return (
    <>
      <SkipLinks locale={locale} />
      {contributionMode && (
        <ContributionDialog
          initialMode={contributionMode}
          key={passport}
          locale={locale}
          date={periodDate}
          participantKey={passport}
          onClose={() => openContribution(null)}
          onSubmitted={(draft, receipt) => {
            confirmRegisteredPass(draft.participantKey ?? "");
            rememberLocalSubmission(
              "/api/contributions",
              receipt.id,
              draft,
              "pending",
              receipt.createdAt,
            );
            triggerTimeGesture("offer");
          }}
        />
      )}
      {startupPhase !== "done" && !reducedMotion && (
        <StartupClock phase={startupPhase} caption={startupCaption} />
      )}
      <main
        className={`archive-shell held-water ${startupPhase === "show" ? "is-loading" : "is-ready"} ${atmosphere.image ? "has-image" : ""} ${cinemaMode ? "is-cinema-shell" : ""}`}
        lang={locale === "zh" ? "zh-CN" : "en"}
        style={
          {
            ...(atmosphere.image ? { "--archive-image": `url(${atmosphere.image})` } : {}),
            ...dayLight(periodDate),
            "--archive-image-opacity": String(siteSettings.backgroundOpacity ?? 0.15),
          } as CSSProperties
        }
      >
        <ReaderHeader
          openDownloads={() => setDownloadRequest(n => n + 1)}
          historyTransfer={historyTransfer}
          {...labels}
          {...feedback}
          {...{
            setLocale: chooseLocale,
            triggerTimeGesture,
            setNotice,
            passport,
            restorePass,
            ensurePass,
            cancelRestore,
            showContribution: Boolean(contributionMode),
            openContribution,
          }}
        />
        <div className="archive-content" id="top">
          <section className="intro-block">
            <MediaEntrance
              key={`${locale}-${film.route}-${passport}`}
              text={t}
              locale={locale}
              film={film}
              switchTarget={alternate.sourceUrl ? alternate.platform : undefined}
              loadOnSwitch={filmChoice?.load}
              onInitialFallback={film.route === "vimeo" && !filmChoice && alternate.sourceUrl
                ? () => setFilmChoice({ route: "bilibili", load: true })
                : undefined}
              onSwitch={load => {
                recordActivity({ kind: "film", id: "main", status: alternate.route }, passport);
                setFilmChoice({ route: alternate.route, load });
              }}
              cinemaMode={cinemaMode}
              onCinemaModeChange={setCinemaMode}
              onMarkRead={() => markContentRead("film", "main")}
              finished={playedThrough(readSet, "film-main")}
              onFinished={() => confirmPlayback("film", "main")}
            />
            <div className="archive-title-field">
              <div className="title-copy">
                {t.eyebrow && <p className="eyebrow">{t.eyebrow}</p>}
                <h2 className="archive-name">{locale === "zh" ? "300条痕迹" : "300 Traces"}</h2>
                <p className="intro-copy">{t.intro}</p>
              </div>
              <SpatialGlass locale={locale} authors={riverAuthors} />
            </div>
          </section>
          <RiverLayer text={t} locale={locale} authors={riverAuthors} depth={depth} />
          <ReadingSummary
            key={"summary-" + passport}
            localOpenings={localOpenings}
            cinemaMode={cinemaMode}
            {...labels}
            {...{ allTraces, publicEventEntries, relatedLinks, readSet, syncState, syncNow }}
          />
          <div className="managed-content-order">
            <PeriodSection
              {...labels}
              {...{
                allTraces,
                periodDate,
                setPeriodDate,
                publicEventEntries,
                contributionIds,
                contributions,
                localStorageHydrated,
                periodImageReadIds,
                periodArticleReadIds,
                setPeriodImageReadIds,
                setPeriodArticleReadIds,
              }}
              order={contentOrderIndex("period")}
              onOpen={markContentRead}
              onTrace={markTraceRead}
            />
            <EncounterSection
              {...labels}
              {...{ allTraces, readSet }}
              order={contentOrderIndex("encounter")}
              onDraw={() => { recordActivity({ kind: "encounter" }, passport); triggerTimeGesture("encounter"); }}
              onRead={markTraceRead}
            />
            <PeriodSoundSection
              key={"sounds-" + passport}
              readSet={readSet}
              onFinished={(id) => confirmPlayback("audio", id)}
              locale={locale}
              text={t}
              date={periodDate}
              dateLabel={formatPeriodDate(periodDate, locale)}
              order={contentOrderIndex("secondary")}
              onRead={(id) => markContentRead("audio", id)}
              onGesture={() => triggerTimeGesture("sound")}
            />

            <AudienceSections
              locale={locale}
              stories={contributions}
              films={filmNotes}
              order={contentOrderIndex("secondary")}
              onOpen={id => markContentRead("event", id)}
              onContribute={openContribution}
            />
            <SecondarySection
              downloadRequest={downloadRequest}
              {...history}
              historyTransfer={historyTransfer}
              triggerTimeGesture={triggerTimeGesture}
              markContentRead={markContentRead}
              order={contentOrderIndex("secondary")}
            />
          </div>
          {atmosphere.audio && (
            <AmbientSoundButton
              src={atmosphere.audio}
              locale={locale}
              text={t}
              onGesture={() => triggerTimeGesture("sound")}
              onNotice={setNotice}
            />
          )}

          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          <TimeEchoView timeGesture={timeGesture} t={t} />
          <ScratchFilmEntrance
            key={passport}
            locale={locale}
            revealedFilm={openedScratchFilm}
            ready={localStorageHydrated && syncReady}
            onReveal={revealScratch}
            onReset={resetScratch}
          />
          {locale === "zh" && <ClosingPassage />}
          {!IS_MAINLAND_BUILD && locale === "en" && (
            <section
              className="country-acknowledgement"
              aria-labelledby="country-acknowledgement-heading"
            >
              <div className="country-flag-pair" aria-label={t.countryFlagAlt}>
                <div
                  className="country-flag-mark"
                  role="img"
                  aria-label="Australian Aboriginal Flag colours"
                >
                  <span aria-hidden="true" />
                </div>
                <div
                  className="country-flag-mark torres-flag-mark"
                  role="img"
                  aria-label="Torres Strait Islander Flag colours"
                >
                  <span aria-hidden="true">✦</span>
                </div>
              </div>
              <div>
                <p className="eyebrow">ACKNOWLEDGEMENT</p>
                <h2 id="country-acknowledgement-heading">{t.countryTitle}</h2>
                <p>{t.countryText}</p>
                <a
                  href="https://www.indigenous.gov.au/acknowledgement-country"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.countryLinkText} ↗
                </a>
              </div>
            </section>
          )}
          {(t.footerLeft.trim() || t.footerRight.trim()) && (
            <footer className="archive-footer">
              {t.footerLeft.trim() && <span>{t.footerLeft}</span>}
              {t.footerRight.trim() && <span>{t.footerRight}</span>}
            </footer>
          )}
        </div>
      </main>
      {feedbackDialog}
    </>
  );
}
