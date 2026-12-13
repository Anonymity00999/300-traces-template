/** A short, locally synthesized resonance. No recording, download or visitor data. */
export function createClockEcho(makeContext: () => AudioContext = () => {
  const Constructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Constructor) throw new Error("Audio unavailable");
  return new Constructor();
}) {
  let context: AudioContext | undefined;
  let nodes: { oscillator: OscillatorNode; gain: GainNode }[] = [];
  let generation = 0, disposed = false, pending = false;
  const stop = () => {
    generation++; pending = false;
    for (const { oscillator, gain } of nodes) {
      try { oscillator.stop(); } catch { /* Already ended. */ }
      oscillator.disconnect(); gain.disconnect();
    }
    nodes = [];
  };
  return {
    async play(): Promise<boolean> {
      if (disposed || pending || nodes.length) return false;
      const request = ++generation;
      pending = true;
      try {
        context ??= makeContext();
        if (context.state !== "running") {
          let timeout: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([context.resume(), new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Audio did not start")), 1800); })]);
          } finally { clearTimeout(timeout); }
        }
        if (disposed || request !== generation || context.state !== "running") return false;
        const start = context.currentTime;
        for (const [index, frequency] of [196, 293.66, 392.8].entries()) {
          const oscillator = context.createOscillator(), gain = context.createGain();
          const node = { oscillator, gain };
          oscillator.type = "sine";
          oscillator.frequency.setValueAtTime(frequency, start);
          oscillator.frequency.exponentialRampToValueAtTime(frequency * .986, start + 1.25);
          gain.gain.setValueAtTime(0, start);
          gain.gain.linearRampToValueAtTime(.032 / (index + 1), start + .035 + index * .025);
          gain.gain.exponentialRampToValueAtTime(.0001, start + 1.25);
          gain.gain.linearRampToValueAtTime(0, start + 1.4);
          oscillator.connect(gain); gain.connect(context.destination);
          oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); nodes = nodes.filter(entry => entry !== node); };
          nodes.push(node); oscillator.start(start); oscillator.stop(start + 1.42);
        }
        return true;
      } catch { stop(); return false; }
      finally { if (request === generation) pending = false; }
    },
    stop,
    dispose() { disposed = true; stop(); void context?.close().catch(() => {}); },
  };
}

export const CLOCK_CONTACT_COPY = {
  zh: {
    touch: "触碰时钟", echo: "触碰时钟，听回响", cue: "回响",
    description: "扭曲的8字形钟面，指针变速，也会短暂倒转。",
    response: "一声低沉回响，渐渐消散。",
    silent: "回响暂时无法播放。", held: "钟面回应了触碰；正在播放的声音保持不变。",
  },
  en: {
    touch: "Touch the clock", echo: "Touch the clock to hear an echo", cue: "Echo",
    description: "A twisted figure-eight clock. Its hands change speed and briefly turn backwards.",
    response: "A low resonance, gradually fading.",
    silent: "The echo could not be played.", held: "The clock responds to touch; your current audio keeps playing.",
  },
} as const;
