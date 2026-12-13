import { useEffect, useMemo, useRef, useState } from "react";
import { PERIOD_AUDIO, type PeriodAudio } from "./data/period-audio";
import { audioDuration, periodAudioUrl, visibleSourceLabel } from "./media";
import { AudioCaptions, AudioSummary, MediaTextAlternative, type CaptionMode } from "./media-accessibility";
import { audioCaptionSource } from "./data/media-alternatives";
import { useAccessibility } from "./accessibility";
import { claimPlayback, useExclusivePlayback } from "./media-coordination";
import { MediaCredits } from "./media-credits";
import { usePeriodPlayback } from "./use-period-playback";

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

function SoundText({ entry, locale, playerRef, settings }: {
  entry: PeriodAudio;
  locale: Labels["locale"];
  playerRef: Playback["playerRef"];
  settings: CaptionSettings;
}) {
  const source = audioCaptionSource(entry.id);
  if (!source) return <AudioSummary id={entry.id} locale={locale} />;
  if (!settings.enabled) return null;
  return (
    <AudioCaptions
      source={source}
      locale={locale}
      playerRef={playerRef}
      mode={settings.mode}
      setMode={settings.setMode}
    />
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
  const playing = active && playback.status === "playing";
  const action = playing ? text.silence : text.periodSoundPlay;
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
          <button
            type="button"
            className={`period-sound-play ${playing ? "is-playing" : ""}`}
            aria-pressed={playing}
            aria-label={`${action}: ${title}`}
            onClick={() => onPlay()}
          >
            {action} <span aria-hidden="true">◌</span>
          </button>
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
        <SoundText entry={entry} locale={locale} playerRef={playback.playerRef} settings={captions} />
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
  const error = status === "failed" ? (zh ? "声音暂时无法播放。" : "Audio is unavailable right now.") : "";

  function play(item: PeriodAudio, seconds?: number) {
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
      <div className={`period-sound-continuity ${entry ? "is-active" : ""}`} hidden={!entry && !error}>
        <div>
          {text.periodSoundContinue && (
            <span className="period-fragment-meta">{text.periodSoundContinue}</span>
          )}
          {entry && <strong>{title}</strong>}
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
                <SoundText key={entry.id} entry={entry} locale={locale} playerRef={playerRef} settings={captions} />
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
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  useExclusivePlayback("ambient", () => audio.current?.pause());
  const fail = () =>
    onNotice(
      locale === "zh"
        ? "环境声音暂时无法加载，请稍后再试。"
        : "The ambient sound could not load. Please try again later.",
    );

  function toggle() {
    const player = audio.current;
    if (!player) return;
    onGesture();
    onNotice("");
    if (!player.paused) return player.pause();
    claimPlayback("ambient");
    if (player.error) player.load();
    void player.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) fail();
    });
  }

  return (
    <>
      <audio
        hidden
        loop
        src={src}
        preload="none"
        ref={audio}
        onError={fail}
        onPause={() => setPlaying(false)}
        onPlay={() => {
          if (!audio.current?.paused) setPlaying(true);
        }}
      />
      <button className="sound-button" type="button" onClick={toggle} aria-pressed={playing}>
        {playing ? text.silence : text.audio} <span aria-hidden="true">◌</span>
      </button>
    </>
  );
}
