// Independent of a catalogue opening. There is no percentage threshold,
// periodic time upload, new telemetry endpoint, or stored playback position.
const prefix = "played-v1-";
export function isPlaybackFlag(id: string) {
  return id.startsWith(prefix);
}
export function playbackFlag(key: string) {
  return prefix + key;
}
export function playbackItem(id: string) {
  return id.slice(prefix.length);
}
export function playedThrough(ids: ReadonlySet<string>, key: string) {
  return ids.has(key) && ids.has(playbackFlag(key));
}
// End events also fire after a seek to the last frame. Require the player's
// own covered intervals, not the elapsed wall time or the scrubber position.
export function coversRecording(ranges: unknown, duration: unknown): boolean {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0 ||
      !Array.isArray(ranges) || !ranges.length) return false;
  let end = 0;
  for (const pair of ranges) {
    if (!Array.isArray(pair) || pair.length !== 2) return false;
    const [a,b] = pair;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || a > end || b < a) return false;
    end = Math.max(end,b);
  }
  return end >= duration;
}

export function audioFinished(audio: HTMLAudioElement) {
  if (!audio.ended || audio.error || audio.seeking || !audio.currentSrc ||
      audio.currentSrc !== audio.src || !audio.hasAttribute("src")) return false;
  const ranges = audio.played;
  return coversRecording(Array.from({length:ranges.length}, (_,i) =>
    [ranges.start(i),ranges.end(i)]),audio.duration);
}
