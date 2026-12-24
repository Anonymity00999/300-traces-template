import { useEffect, useMemo, useState } from "react";
import { audioFinished, playedThrough } from "./media-end";
import { PERIOD_AUDIO, type PeriodAudio } from "./data/period-audio";
import { audioDuration, periodAudioUrl } from "./media";
import { AudioCaptionMenu, AudioCaptions, AudioSummary, EpisodeSummary, MediaTextAlternative, UnavailableAudioCaptions, type CaptionMode } from "./media-accessibility";
import { audioCaptionSource } from "./data/media-alternatives";
import { useAccessibility } from "./accessibility";
import { useAudioPlayback, usePeriodPlayback } from "./use-period-playback";
import { recordActivity } from "./reader-activity";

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
  readSet: ReadonlySet<string>;
  onFinished: (id: string) => void;
};

function entriesForDate(date: string) {
  return PERIOD_AUDIO.filter((entry) => entry.status === "approved" && entry.date === date).sort(
    (a, b) => Number(Boolean(periodAudioUrl(b))) - Number(Boolean(periodAudioUrl(a))),
  );
}

type CaptionSettings = {
  mode: CaptionMode;
  setMode: (mode: CaptionMode) => void;
};

// Ordinary listening is independent of the global accessibility switch.
function useSoundCaptions(id = "period-sound"): CaptionSettings {
  const { preferences, update } = useAccessibility();
  const [local, setLocal] = useState(false);
  const [language, setLanguage] = useState<Exclude<CaptionMode, "off">>("both");
  useEffect(() => {
    if (preferences.enabled) setLocal(false);
  }, [preferences.enabled]);
  const enabled = preferences.enabled ? preferences.captions : local;
  function setMode(next: CaptionMode) {
    if (next !== (enabled ? language : "off")) recordActivity({ kind: "captions", id, status: next });
    if (next !== "off") setLanguage(next);
    if (preferences.enabled) update({ captions: next !== "off" });
    else setLocal(next !== "off");
  }
  return { mode: enabled ? language : "off", setMode };
}

function SoundText({ entry, locale, playback, settings }: {
  entry: PeriodAudio;
  locale: Labels["locale"];
  playback: Playback;
  settings: CaptionSettings;
}) {
  const source = audioCaptionSource(entry.id);
  return (
    <>
      {source && (
        <AudioCaptions
          source={source}
          locale={locale}
          playerRef={playback.playerRef}
          following={playback.status === "playing" || playback.status === "buffering"}
          {...settings}
        />
      )}
      <AudioSummary id={entry.id} locale={locale} />
    </>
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

function ProgrammeLink({ entry, locale, onRead, failed = false }: {
  entry: PeriodAudio;
  locale: Labels["locale"];
  onRead: () => void;
  failed?: boolean;
}) {
  const alternative = entry.alternatePage;
  if (!alternative) return null;
  const zh = locale === "zh";
  const label = alternative.kind === "apple"
    ? (zh ? "Apple 播客" : "Apple Podcasts")
    : (zh ? "本期访谈 · YouTube" : "Interview from this episode · YouTube");
  const title = zh ? entry.titleZh : entry.titleEn;
  return (
    <a href={alternative.url} target="_blank" rel="noopener noreferrer" onClick={onRead}
      className={failed ? "sound-error-link" : "sound-episode-link"}
      aria-label={zh ? label + " · " + title + "（新窗口）" : label + " · " + title + " (opens in a new tab)"}>
      {label} ↗
    </a>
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
  finished,
}: Labels & {
  finished: boolean;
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
  const duration = audioDuration(entry.duration, locale);
  const titleId = `sound-title-${entry.id}`;
  const listing = !playable ? entry.listing : undefined;
  const time = listing?.kind === "cctv" ? listing.time : undefined;
  const originalTitle = listing?.kind === "cctv"
    ? `《中国新闻》 ${entry.sourceDate.replace(/-/g, "")} ${listing.time}`
    : listing?.title;
  const sourceName = listing?.kind === "cctv" ? (locale === "zh" ? "央视网" : "CCTV")
    : listing?.kind === "nga" ? (locale === "zh" ? "澳大利亚国家美术馆" : "National Gallery of Australia") : "";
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
        {duration && <span className="period-fragment-meta">{duration}</span>}
        <h3 id={titleId}>{title}{time && <>{" "}<time dateTime={entry.sourceDate + "T" + time + ":00+08:00"}>{time}</time></>}</h3>
        {playable && finished && <span className="playback-confirmed"><span aria-hidden="true">✓ </span>{locale === "zh" ? "已听完" : "Listened to the end"}</span>}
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
      </div>
      <div className="period-sound-actions">
        <a
          href={entry.sourceUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={sourceName
            ? [text.periodSoundOpen, sourceName, title, time, locale === "zh" ? "新窗口" : "opens in a new tab"].filter(Boolean).join(" · ")
            : `${text.periodSoundOpen}: ${title}`}
          onClick={onRead}
        >
          {text.periodSoundOpen} ↗
        </a>
        <ProgrammeLink entry={entry} locale={locale} onRead={onRead} />
      </div>
      {active && playback.status !== "failed" && (
        <SoundText entry={entry} locale={locale} playback={playback} settings={captions} />
      )}
      {active && playback.status === "failed" && audioCaptionSource(entry.id)?.kind === "files"
        ? <UnavailableAudioCaptions source={audioCaptionSource(entry.id)!} locale={locale} onRead={onRead} />
        : !playable
        ? <EpisodeSummary id={entry.id} locale={locale} titleId={titleId} title={originalTitle}
            lang={listing?.kind === "cctv" ? "zh" : "en"} onRead={onRead} />
        : <MediaTextAlternative
        showSource={false}
        titleId={titleId}
        id={entry.id}
        locale={locale}
        playerRef={active ? playback.playerRef : undefined}
        active={active}
        onSeek={playable ? onPlay : undefined}
        onRead={onRead}
      />}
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
  readSet,
  onFinished,
}: SectionProps) {
  const playback = usePeriodPlayback();
  const captions = useSoundCaptions(playback.entry?.id);
  const { entry, playerRef, status } = playback;
  const entries = useMemo(() => entriesForDate(date), [date]);
  const zh = locale === "zh";
  const title = entry && (zh ? entry.titleZh : entry.titleEn);
  const waiting = waitLabel(status, locale);
  const error = status === "failed" ? (zh ? "声音暂时无法播放。" : "This recording is currently unavailable.") : "";

  function play(item: PeriodAudio, seconds?: number) {
    if (seconds === undefined && item.id === entry?.id && status === "loading") {
      playback.toggle(item);
      return;
    }
    onGesture();
    playback.toggle(item, seconds, onRead);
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
          {(!entry || error || !audioCaptionSource(entry.id)) && (
            <AudioCaptionMenu locale={locale} {...captions} />
          )}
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
              finished={playedThrough(readSet, "audio-" + item.id)}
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
          {error && entry && (
            <ProgrammeLink entry={entry} locale={locale} failed onRead={() => onRead(entry.id)} />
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
          controlsList="nodownload"
          preload="none"
          aria-label={entry ? `${text.periodSoundPlay}: ${title}` : text.periodSoundPlay}
          {...playback.events}
          onEnded={event => {
            playback.events.onEnded();
            if (entry && audioFinished(event.currentTarget)) onFinished(entry.id);
          }}
        />
        {entry && (
          <>
            {entry.date !== date && !error && (
              <SoundText key={entry.id} entry={entry} locale={locale} playback={playback} settings={captions} />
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
  const { playerRef, status, events, start, pauseByReader } = useAudioPlayback("ambient");
  const waiting = waitLabel(status, locale);
  useEffect(() => {
    if (status === "failed") onNotice(locale === "zh"
      ? "环境声音暂时无法加载，请稍后再试。"
      : "Couldn’t load the ambient sound. Please try again later.");
  }, [status, locale, onNotice]);

  function toggle() {
    const player = playerRef.current;
    if (!player) return;
    onGesture();
    onNotice("");
    if (!player.paused) return pauseByReader();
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
