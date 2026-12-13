"use client";
import { ContributionDialog } from "./contributions";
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
import { publicLinks, vimeoUrl, bilibiliVideoUrl } from "./reader-catalog";
import { formatPeriodDate } from "./reader-labels";
import { StartupClock, TimeEchoView, RiverLayer, useReaderClock } from "./reader-clock";
import { useArchiveData } from "./use-archive-data";
import { useReadingProgress } from "./use-reading-progress";
import { useFeedback } from "./use-feedback";
import { ReaderHeader } from "./reader-header";
import { PeriodSection, INITIAL_PERIOD_DATE } from "./period-section";
import { EncounterSection } from "./encounter-section";
import { SecondarySection } from "./secondary-section";
import { ReadingSummary } from "./reading-summary";
import "./held-water.css";

export function TraceArchive() {
  const { reducedMotion } = useAccessibility();
  const { startupPhase, timeGesture, triggerTimeGesture } = useReaderClock(reducedMotion);
  const {
    allTraces,
    riverAuthors,
    publicEventEntries,
    contributions,
    contributionIds,
    atmosphere,
    siteSettings,
  } = useArchiveData();
  const {
    passport,
    readIds,
    readingTime,
    readSet,
    periodImageReadIds,
    periodArticleReadIds,
    setPeriodImageReadIds,
    setPeriodArticleReadIds,
    syncReady,
    syncState,
    localStorageHydrated,
    restorePass,
    markTraceRead,
    markContentRead,
  } = useReadingProgress(triggerTimeGesture);
  const [locale, setLocale] = useState<CopyLocale>(() => (localRead(LOCALE_KEY) === "zh" ? "zh" : "en"));
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = locale === "zh" ? "300条痕迹 · 阅读档案" : "300 Traces · Reading archive";
    localWrite(LOCALE_KEY, locale);
  }, [locale]);
  const t = useMemo(
    () => resolvePageCopy(locale, allTraces.length, siteSettings[locale]),
    [locale, allTraces.length, siteSettings],
  );
  const relatedLinks = useMemo(() => publicLinks(siteSettings.relatedLinks), [siteSettings.relatedLinks]);

  const [periodDate, setPeriodDate] = useState<string>(() =>
    typeof window === "undefined"
      ? INITIAL_PERIOD_DATE
      : contributionDateFromLocation(window.location.search) || INITIAL_PERIOD_DATE,
  );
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
    triggerTimeGesture("date");
  }, [periodDate, triggerTimeGesture]);
  const startupCaption = t.startup || (locale === "zh" ? "档案正在靠近…" : "The archive is approaching…");
  const contentOrder = normalizeContentOrder(siteSettings.contentOrder);
  const contentOrderIndex = (id: ManagedContentId) => contentOrder.indexOf(id);
  const { feedbackDialog, ...feedback } = useFeedback({
    locale,
    t,
    setNotice,
    triggerTimeGesture,
  });
  const openedScratchFilm = revealedScratchFilm(readSet);
  const [showContribution, setShowContribution] = useState(false);
  const labels = { locale, t };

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
      {showContribution && (
        <ContributionDialog
          locale={locale}
          date={periodDate}
          participantKey={passport}
          onClose={() => setShowContribution(false)}
          onSubmitted={(draft, receipt) => {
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
        className={`archive-shell held-water ${startupPhase === "done" ? "is-ready" : "is-loading"} ${atmosphere.image ? "has-image" : ""} ${cinemaMode ? "is-cinema-shell" : ""}`}
        lang={locale === "zh" ? "zh-CN" : "en"}
        style={
          {
            ...(atmosphere.image ? { "--archive-image": `url(${atmosphere.image})` } : {}),
            "--archive-image-opacity": String(siteSettings.backgroundOpacity ?? 0.15),
          } as CSSProperties
        }
      >
        <ReaderHeader
          {...labels}
          {...feedback}
          {...{
            setLocale,
            triggerTimeGesture,
            setNotice,
            passport,
            restorePass,
            showContribution,
            setShowContribution,
          }}
        />
        <div className="archive-content" id="top">
          <section className="intro-block">
            <MediaEntrance
              key={vimeoUrl || bilibiliVideoUrl}
              text={t}
              locale={locale}
              vimeoUrl={vimeoUrl}
              bilibiliVideoUrl={bilibiliVideoUrl}
              cinemaMode={cinemaMode}
              onCinemaModeChange={setCinemaMode}
              onMarkRead={() => markContentRead("film", "main")}
            />
            <div className="archive-title-field">
              <div className="title-copy">
                {t.eyebrow && <p className="eyebrow">{t.eyebrow}</p>}
                <h2 className="archive-name">{locale === "zh" ? "300条痕迹" : "300 Traces"}</h2>
                <p className="intro-copy">{t.intro}</p>
              </div>
              <SpatialGlass locale={locale} />
            </div>
          </section>
          <RiverLayer text={t} locale={locale} authors={riverAuthors} />
          <ReadingSummary
            {...labels}
            {...{ allTraces, publicEventEntries, relatedLinks, readSet, syncState }}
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
              onDraw={() => triggerTimeGesture("encounter")}
              onRead={markTraceRead}
            />
            <PeriodSoundSection
              locale={locale}
              text={t}
              date={periodDate}
              dateLabel={formatPeriodDate(periodDate, locale)}
              order={contentOrderIndex("secondary") - 0.5}
              onRead={(id) => markContentRead("audio", id)}
              onGesture={() => triggerTimeGesture("sound")}
            />

            <SecondarySection
              {...labels}
              {...{
                passport,
                allTraces,
                readSet,
                readIds,
                readingTime,
                periodImageReadIds,
                periodArticleReadIds,
                relatedLinks,
                publicEventEntries,
                triggerTimeGesture,
                markContentRead,
              }}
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
            onReveal={(id) => markContentRead("film", id)}
          />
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
          <footer className="archive-footer">
            <span>{t.footerLeft}</span>
            <span>{t.footerRight}</span>
          </footer>
        </div>
      </main>
      {feedbackDialog}
    </>
  );
}
