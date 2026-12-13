import { useEffect, useMemo, useState } from "react";
import { PERIOD_AUDIO, type PeriodAudio } from "./data/period-audio";
import { audioDuration, periodAudioUrl, visibleSourceLabel } from "./media";
import { AudioCaptions, AudioSummary, MediaTextAlternative, type CaptionMode } from "./media-accessibility";
import { audioCaptionSource } from "./data/media-alternatives";
import { useAccessibility } from "./accessibility";
import { MediaCredits } from "./media-credits";
import { useAudioPlayback, usePeriodPlayback } from "./use-period-playback";

type Labels = {
  text: Record<string, string>;
  locale: "zh" | "en";
};
type SoundProps = Labels & { onGesture: () => void };
type Playback = ReturnType<typeof usePeriodPlayback>;
type SectionProps = SoundProps & {
  date: string;
  dateLabel: string;
  order: number;
  onRead: (id: string) => void;
};

function entriesForDate(date: string) {
  return PERIOD_AUDIO.filter((entry) => entry.status === "approved" && entry.date === date).sort(
    (a, b) => Number(Boolean(periodAudioUrl(b))) - Number(Boolean(periodAudioUrl(a))),
  );
}

type CaptionSettings = {
  mode: CaptionMode;
  setMode: (mode: CaptionMode) => void;
  enabled: boolean;
  change: (enabled: boolean) => void;
};

// Ordinary listening is independent of the global accessibility switch.
function useSoundCaptions(): CaptionSettings {
  const { preferences, update } = useAccessibility();
  const [local, setLocal] = useState(false);
  const [mode, setMode] = useState<CaptionMode>("both");
  useEffect(() => {
    if (preferences.enabled) setLocal(false);
  }, [preferences.enabled]);
  return {
    mode, setMode,
    enabled: preferences.enabled ? preferences.captions : local,
    change: enabled => preferences.enabled ? update({ captions: enabled }) : setLocal(enabled),
  };
}

function CaptionButton({ id, locale, settings, onStart }: {
  id: string;
  locale: Labels["locale"];
  settings: CaptionSettings;
  onStart?: () => void;
}) {
  if (!audioCaptionSource(id)) return null;
  const zh = locale === "zh";
  const label = onStart
    ? (zh ? "带字幕播放" : "Play with captions")
    : (zh ? "字幕" : "Captions");
  return (
    <button
      type="button"
      className={onStart ? "audio-caption-start" : "audio-caption-toggle"}
      aria-pressed={onStart ? undefined : settings.enabled}
      onClick={() => {
        if (onStart) settings.setMode("both");
        settings.change(onStart ? true : !settings.enabled);
        onStart?.();
      }}
    >
      <b aria-hidden="true">CC</b>
      {label}
    </button>
  );
}

function SoundText({ entry, locale, playback, settings }: {
  entry: PeriodAudio;
  locale: Labels["locale"];
  playback: Playback;
  settings: CaptionSettings;
}) {
  const source = audioCaptionSource(entry.id);
  if (!source) return <AudioSummary id={entry.id} locale={locale} />;
  if (!settings.enabled) return null;
  return (
    <AudioCaptions
      source={source}
      locale={locale}
      playerRef={playback.playerRef}
      following={playback.status === "playing" || playback.status === "buffering"}
      onClose={() => settings.change(false)}
      mode={settings.mode}
      setMode={settings.setMode}
    />
  );
}

function waitLabel(status: Playback["status"], locale: Labels["locale"]) {
  const zh = locale === "zh";
  if (status === "loading") return zh ? "加载中…" : "Loading…";
  if (status === "buffering") return zh ? "缓冲中…" : "Buffering…";
  return "";
}

function PlaybackButton({ status, locale, text, title, onClick }: Labels & {
  status: Playback["status"];
  title?: string;
  onClick: () => void;
}) {
  const zh = locale === "zh";
  const waiting = waitLabel(status, locale);
  const playing = status === "playing";
  const action = {
    loading: zh ? "取消" : "Cancel",
    buffering: zh ? "暂停" : "Pause",
    failed: zh ? "重试播放" : "Retry playback",
    playing: text.silence,
    paused: title ? text.periodSoundPlay : text.audio,
  }[status];
  const name = [waiting, action].filter(Boolean).join(" ");
  return (
    <button
      type="button"
      className={title ? `period-sound-play${playing ? " is-playing" : ""}` : "sound-button"}
      aria-pressed={playing}
      aria-label={title ? `${name}: ${title}` : name}
      onClick={onClick}
    >
      {waiting && <span className="sound-wait">{waiting}</span>}
      {action}
      {!waiting && <span aria-hidden="true">◌</span>}
    </button>
  );
}

function SoundCard({
  entry,
  locale,
  text,
  playback,
  captions,
  onRead,
  onPlay,
}: Labels & {
  entry: PeriodAudio;
  playback: Playback;
  captions: CaptionSettings;
  onRead: () => void;
  onPlay: (seconds?: number) => void;
}) {
  const playable = Boolean(periodAudioUrl(entry));
  const active = playback.entry?.id === entry.id;
  const title = locale === "en" ? entry.titleEn : entry.titleZh;
  const note = locale === "en" ? entry.noteEn : entry.noteZh;
  const source = locale === "en" ? entry.sourceLabelEn || entry.sourceLabel : entry.sourceLabel;
  const titleId = `sound-title-${entry.id}`;
  return (
    <article className="period-sound-card" data-audio-id={entry.id}>
      <span className="period-sound-mark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      <div>
        <span className="period-fragment-meta">
          {visibleSourceLabel(source)}
          {entry.duration && <> · {audioDuration(entry.duration, locale)}</>}
        </span>
        <h3 id={titleId}>{title}</h3>
        {note && <p>{note}</p>}
        {playable && (
          <PlaybackButton
            status={active ? playback.status : "paused"}
            title={title}
            locale={locale}
            text={text}
            onClick={() => onPlay()}
          />
        )}
        {playable && (
          <CaptionButton
            id={entry.id}
            locale={locale}
            settings={captions}
            onStart={active ? undefined : () => onPlay()}
          />
        )}
      </div>
      <div className="period-sound-actions">
        <a
          href={entry.sourceUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`${text.periodSoundOpen}: ${title}`}
          onClick={onRead}
        >
          {text.periodSoundOpen} ↗
        </a>
        {entry.downloadUrl && (
          <a
            className="sound-download"
            href={entry.downloadUrl}
            target="_blank"
            rel="noreferrer"
            onClick={onRead}
          >
            {text.periodSoundDownload} ↓
          </a>
        )}
        <MediaCredits entry={entry} locale={locale} />
      </div>
      {active && playback.status !== "failed" && (
        <SoundText entry={entry} locale={locale} playback={playback} settings={captions} />
      )}
      <MediaTextAlternative
        titleId={titleId}
        id={entry.id}
        locale={locale}
        playerRef={active ? playback.playerRef : undefined}
        active={active}
        onSeek={playable ? onPlay : undefined}
        onRead={onRead}
      />
    </article>
  );
}

export function PeriodSoundSection({
  date,
  dateLabel,
  order,
  text,
  locale,
  onRead,
  onGesture,
}: SectionProps) {
  const playback = usePeriodPlayback();
  const captions = useSoundCaptions();
  const { entry, playerRef, status } = playback;
  const entries = useMemo(() => entriesForDate(date), [date]);
  const zh = locale === "zh";
  const title = entry && (zh ? entry.titleZh : entry.titleEn);
  const waiting = waitLabel(status, locale);
  const error = status === "failed" ? (zh ? "声音暂时无法播放。" : "Audio is unavailable right now.") : "";

  function play(item: PeriodAudio, seconds?: number) {
    if (seconds === undefined && item.id === entry?.id && status === "loading") {
      playback.toggle(item);
      return;
    }
    onRead(item.id);
    onGesture();
    playback.toggle(item, seconds);
  }

  function stop() {
    playback.stop();
    requestAnimationFrame(() =>
      document.getElementById("period-sound-heading")?.focus({ preventScroll: true }),
    );
  }

  return (
    <section
      className="period-sound-layer"
      id="sound-section"
      style={{ order }}
      aria-labelledby="period-sound-heading"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">{text.periodSoundTitle}</p>
          <h2 id="period-sound-heading" tabIndex={-1}>
            <span className="sr-only">{zh ? "声音 · " : "Sound for "}</span>
            {dateLabel}
          </h2>
        </div>
        {text.periodSoundNote && <span className="period-intro">{text.periodSoundNote}</span>}
      </div>
      {entries.length ? (
        <div className="period-sound-list">
          {entries.map((item) => (
            <SoundCard
              key={item.id}
              entry={item}
              locale={locale}
              text={text}
              playback={playback}
              captions={captions}
              onRead={() => onRead(item.id)}
              onPlay={(seconds) => play(item, seconds)}
            />
          ))}
        </div>
      ) : (
        <p className="period-empty">{text.periodSoundEmpty}</p>
      )}
      <span className="sr-only" role="status">{waiting && `${waiting} ${title}`}</span>
      <div className={`period-sound-continuity ${entry ? "is-active" : ""}`} hidden={!entry && !error}>
        <div>
          {text.periodSoundContinue && (
            <span className="period-fragment-meta">{text.periodSoundContinue}</span>
          )}
          {entry && <strong>{title}</strong>}
          {waiting && <span className="sound-wait" aria-hidden="true">{waiting}</span>}
          {error && (
            <span className="period-sound-error" role="status">
              {error}
            </span>
          )}
          {error && entry?.sourceUrl && (
            <a
              className="sound-error-link"
              href={entry.sourceUrl}
              target="_blank"
              rel="noreferrer"
              onClick={() => onRead(entry.id)}
            >
              {text.periodSoundOpen} ↗
            </a>
          )}
        </div>
        <audio
          ref={playerRef}
          className="period-sound-continuity-player"
          controls
          preload="none"
          aria-label={entry ? `${text.periodSoundPlay}: ${title}` : text.periodSoundPlay}
          {...playback.events}
        />
        {entry && (
          <>
            {entry.date !== date && !error && (
              <>
                <CaptionButton id={entry.id} locale={locale} settings={captions} />
                <SoundText key={entry.id} entry={entry} locale={locale} playback={playback} settings={captions} />
              </>
            )}
            <button type="button" className="period-sound-stop" onClick={stop}>
              {zh ? "停止播放" : "Stop playback"}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function AmbientSoundButton({
  src,
  text,
  locale,
  onGesture,
  onNotice,
}: SoundProps & { src: string; onNotice: (message: string) => void }) {
  const { playerRef, status, events, start, pause } = useAudioPlayback("ambient");
  const waiting = waitLabel(status, locale);
  useEffect(() => {
    if (status === "failed") onNotice(locale === "zh"
      ? "环境声音暂时无法加载，请稍后再试。"
      : "The ambient sound could not load. Please try again later.");
  }, [status, locale, onNotice]);

  function toggle() {
    const player = playerRef.current;
    if (!player) return;
    onGesture();
    onNotice("");
    if (!player.paused) return pause();
    if (player.error || status === "failed") player.load();
    start();
  }

  return (
    <>
      <audio hidden loop src={src} preload="none" ref={playerRef} {...events} />
      <PlaybackButton status={status} locale={locale} text={text} onClick={toggle} />
      <span className="sr-only" role="status">{waiting}</span>
    </>
  );
}
