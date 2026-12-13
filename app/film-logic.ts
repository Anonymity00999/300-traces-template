export const FILM_ORIGIN = "https://player.vimeo.com";
export function filmTime(value: unknown, maximum = 243.8827) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= maximum + 0.2 ? Math.min(value, maximum) : undefined;
}
export function descriptionSync(video: { seconds: number; playing: boolean; buffering: boolean; rate: number }, audioSeconds: number) {
  const seconds = filmTime(video.seconds) ?? 0;
  return {
    seconds, seek: !Number.isFinite(audioSeconds) || Math.abs(audioSeconds - seconds) > 0.65,
    play: video.playing && !video.buffering && seconds < 243.8,
    rate: Number.isFinite(video.rate) ? Math.min(2, Math.max(0.5, video.rate)) : 1,
  };
}
