import { useMemo, useRef, useState } from "react";
import { PERIOD_AUDIO, type PeriodAudio } from "./data/period-audio";
import { audioDuration, periodAudioUrl, visibleSourceLabel } from "./media";
import { AudioCaptions, MediaTextAlternative } from "./media-accessibility";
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

function SoundCard({
  entry,
  locale,
  text,
  playback,
  onRead,
  onPlay,
}: Labels & {
  entry: PeriodAudio;
  playback: Playback;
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
            <AudioCaptions key={entry.id} id={entry.id} locale={locale} playerRef={playerRef} />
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
