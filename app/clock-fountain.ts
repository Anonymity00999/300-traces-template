import { projectClockPoint } from "./spatial-clock.ts";

type Pose = { second: number; minute: number; hour: number; breath: number };
type Point = { x: number; y: number };
const TAU = Math.PI * 2;
const random = (seed: number) => {
  const n = Math.sin(seed * 119.91 + 4.73) * 42371.17;
  return n - Math.floor(n);
};
const ease = (v: number) => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

// Pointer timestamps keep the gesture independent of rendering speed and
// the longer audio cooldown. A swipe, long press or pinch breaks the sequence.
type Contact = Pick<PointerEvent, "pointerId" | "clientX" | "clientY" | "timeStamp">;
export function clockTaps() {
  let start: Contact | undefined;
  let count = 0;
  let last = -Infinity;
  function cancel() {
    start = undefined;
    count = 0;
  }
  function move(event: Contact) {
    if (!start || event.pointerId !== start.pointerId) return;
    if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 14) cancel();
  }
  return {
    cancel, move,
    down(event: Contact & Pick<PointerEvent, "isPrimary" | "button">) {
      if (start || !event.isPrimary || event.button !== 0) return cancel();
      // Only retain coordinates, never a DOM event or its target.
      const { pointerId, clientX, clientY, timeStamp } = event;
      start = { pointerId, clientX, clientY, timeStamp };
    },
    up(event: Contact) {
      move(event);
      if (!start || event.pointerId !== start.pointerId) return 0;
      const duration = event.timeStamp - start.timeStamp;
      start = undefined;
      if (duration < 0 || duration > 500) {
        cancel();
        return 0;
      }
      if (event.timeStamp < last || event.timeStamp - last > 650) count = 0;
      last = event.timeStamp;
      const taps = ++count;
      if (taps === 3) cancel();
      return taps;
    },
  };
}

// Use the clock's visible time, including for the waiting period. A small
// amount of pointer noise should not prevent a deliberate hold.
export function clockDwell() {
  let hold: Point | null = null;
  let launchAt = Infinity;
  let released = false;
  let pointerInside = false;
  let waitForExit = false;
  return {
    aim(x: number, y: number, time: number) {
      pointerInside = true;
      if (released || waitForExit || (!hold && launchAt !== Infinity)) return;
      if (hold && Math.hypot(x - hold.x, y - hold.y) <= 6) return;
      hold = { x, y };
      launchAt = time + 3;
    },
    activate(time: number, source: "keyboard" | "triple-tap") {
      if (released) return;
      waitForExit = false;
      hold = null;
      launchAt = source === "triple-tap" ? time : time + 3;
    },
    leave() {
      pointerInside = false;
      waitForExit = false;
      if (hold && !released) launchAt = Infinity;
      hold = null;
    },
    // Pointer jitter at the end must not start an unrequested third lap.
    // A fresh entry or an explicit triple tap or keyboard activation can replay it.
    reset(finished = false) {
      waitForExit = finished && pointerInside;
      pointerInside = false;
      hold = null;
      launchAt = Infinity;
      released = false;
    },
    age(time: number) {
      const age = time - launchAt;
      if (age >= 0) released = true;
      return age;
    },
  };
}

// Project the same point as the centre of the glass shader, including the
// rotation and contraction of the ripple when the pointer is off centre.
export function clockPivot(x: number, y: number, ripple: number, strength: number, turnX: number, turnY: number, breath: number) {
  const r = Math.hypot(x, y);
  const memory = Math.max(ease(ripple / .14) * Math.max(0, 1 - ripple / 2.4), strength * .72) * Math.exp(-r * 2.05);
  const twist = memory * (1.55 + .24 * Math.sin(ripple * 3 + breath));
  const scale = Math.max(.72, 1 - memory * .22);
  const u = x - scale * (Math.cos(twist) * x + Math.sin(twist) * y);
  const v = y - scale * (Math.cos(twist) * y - Math.sin(twist) * x);
  const wave = Math.sin(r * 16 - ripple * 5 + Math.atan2(-y, -x) * 2);
  return projectClockPoint(u, v, turnX, turnY, breath, memory * (wave * .072 - Math.exp(-r * 6) * .06));
}

type Scene = { w: number; h: number; origin: Point; hands: Pose; turn: number };

// Each successive pair leaves on opposite sides of the spindle. The second
// hand carries the orbit, the other hands change its inclination. Projection
// from a moving point in depth makes the nearer letters accelerate past us.
export function flight(scene: Scene, index: number, progress: number) {
  const { w, h, origin, hands, turn } = scene;
  const p = Math.max(0, Math.min(1, progress));
  const seed = Math.floor(index / 2);
  const depth = random(index + 81);
  const phase = hands.second + turn * 1.6 + (index % 2) * Math.PI + seed * .69;
  const orbit = phase + 4.2 * (1 - Math.exp(-p * 3.1)) + .28 * Math.sin(hands.minute + p * 6 + seed);
  const roll = .34 * Math.sin(hands.hour + p * 4.2) + turn;
  const x = Math.cos(orbit);
  const y = Math.sin(orbit);
  const z = p * (.67 + depth * .26) + Math.sin(p * Math.PI) * y * .15;
  const zoom = 1 / (1 - z);
  const radius = (.53 + .14 * random(index * 5)) * p * zoom;
  const drift = ease(p * 1.6);
  const spreadX = (w / 2 - origin.x) * drift + (.53 * w + .085 * h) * (x * Math.cos(roll) - y * Math.sin(roll));
  const spreadY = (h / 2 - origin.y) * drift + (.55 * h + .06 * w) * (y * Math.cos(roll) + x * Math.sin(roll));
  return {
    x: origin.x + radius * spreadX,
    y: origin.y + radius * spreadY,
    alpha: ease(p / .12) * (1 - ease((p - .72) / .27)),
    tilt: .28 * Math.cos(orbit + roll) + roll * .58,
    yaw: .8 * Math.sin(orbit + p * 3),
    size: Math.min(86, (w < 620 ? 9 : 11) * (.89 + depth * .54) * zoom * (1 + 1.75 * z * z)),
    z,
  };
}

// Shuffle once per performance, not once per name. Repeating that same order
// keeps each person's two appearances a full lap apart, even across the seam.
// Capturing both the roster and tempo once prevents a rotation or a refresh
// from skipping names or showing the same one twice in a single lap.
export function fountainScore(authors: readonly string[], width: number, draw = Math.random) {
  const names = [...new Set(authors.map(name => name.trim().normalize()).filter(Boolean))];
  if (!names.length) return null;
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(draw() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const interval = width < 620 ? .164 : .108;
  // No flight lasts six seconds, even with just one name in a new archive.
  const lap = Math.max(6, names.length * interval + .9);
  const cues = [0, lap].flatMap(start =>
    names.map((label, i) => ({ label, at: start + i * interval })),
  );
  return { cues, end: cues[cues.length - 1].at + 6.5 };
}

export function createNameFountain(canvas: HTMLCanvasElement) {
  let ctx: CanvasRenderingContext2D | null = null;
  const dwell = clockDwell();
  let score: ReturnType<typeof fountainScore> = null;
  let started = 0;
  function clear(finished = false) {
    score = null;
    dwell.reset(finished);
    if (canvas.width) canvas.width = canvas.height = 0;
    canvas.hidden = true;
  }
  function paint(elapsed: number, authors: readonly string[], scene: Scene, controls: Point[]) {
    if (elapsed < 0) return;
    const { w, h, origin } = scene;
    if (!score) {
      if (!authors.length) return;
      score = fountainScore(authors, w);
      if (!score) return;
      started = elapsed;
    }
    const age = elapsed - started;
    if (age >= score.end) return clear(true);
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3200000 / (w * h)));
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const c = ctx ??= canvas.getContext("2d");
    if (!c) return clear(true);
    canvas.hidden = false;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);
    c.save();
    // Let the final names finish their paths as the sky gives way to glass.
    const veil = ease(age / 1.65) * ease((score.end - age) / 2.8);
    const radius = Math.min(w * .68, h * .66, 495);
    const dusk = c.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, radius);
    dusk.addColorStop(0, "rgba(6,42,51,.24)");
    dusk.addColorStop(.42, "rgba(10,50,58,.64)");
    dusk.addColorStop(.8, "rgba(12,42,51,.96)");
    dusk.addColorStop(1, "#0a202b");
    c.globalAlpha = veil;
    c.fillStyle = dusk;
    c.fillRect(0, 0, w, h);
    // A distant plane of water and a faster one close to the lens.
    for (let i = 0; i < 174; i++) {
      const phase = (random(i + 404) + age * (.036 + .055 * random(i))) % 1;
      const angle = i * 2.39996 + phase * .83 + scene.hands.minute * .22;
      const reach = phase * (.55 + random(i + 83) * .72);
      const x = origin.x + (w * (.5 + .82 * Math.cos(angle)) - origin.x) * reach;
      const y = origin.y + (h * (.5 + .86 * Math.sin(angle)) - origin.y) * reach;
      c.globalAlpha = veil * Math.sin(phase * Math.PI) * (.12 + random(i + 77) * .55);
      c.fillStyle = i % 4 === 0 ? "#ffcd91" : "#b3d6db";
      c.beginPath();
      c.arc(x, y, .35 + phase * random(i + 44) * 1.5, 0, TAU);
      c.fill();
    }
    // Dim trails follow the velocity of the letters, not the mouse.
    const visible = [];
    for (let i = 0; i < score.cues.length; i++) {
      const { at, label } = score.cues[i];
      if (at > age) break;
      if (age - at >= 6) continue;
      const p = (age - at) / (3.9 + random(i + 6) * 2);
      if (p >= 1) continue;
      const point = flight(scene, i, p);
      if (point.x < -240 || point.x > w + 240 || point.y < -100 || point.y > h + 100) continue;
      visible.push({ i, p, point, label });
    }
    visible.sort((a, b) => a.point.z - b.point.z);
    c.lineCap = "round";
    for (const { i, p, point } of visible) {
      const tail = flight(scene, i, p - .105);
      const middle = flight(scene, i, p - .052);
      c.globalAlpha = point.alpha * .33;
      c.strokeStyle = i % 3 ? "#98c5c3" : "#d7b383";
      c.lineWidth = .65;
      c.beginPath();
      c.moveTo(tail.x, tail.y);
      c.quadraticCurveTo(2 * middle.x - (tail.x + point.x) / 2, 2 * middle.y - (tail.y + point.y) / 2, point.x, point.y);
      c.stroke();
      c.fillStyle = "#ffe1ac";
      c.globalAlpha = point.alpha * .82;
      c.beginPath();
      c.arc(middle.x, middle.y, .8 + point.z, 0, TAU);
      c.fill();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = '500 32px "Baskerville", "Songti SC", "Noto Serif CJK SC", Georgia, serif';
    for (const { i, point, label } of visible) {
      const { x, y, tilt, yaw, size, z, alpha } = point;
      const scale = size / 32;
      // Let nearby lettering gently occlude more distant names at crossings.
      let presence = 1;
      for (const { point: other } of visible) {
        if (other.z <= z || other.alpha < .3) continue;
        const distance = Math.hypot((x - other.x) * .43, y - other.y);
        presence = Math.min(presence, .12 + .88 * ease(distance / (size + other.size)));
      }
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      c.transform(scale * Math.cos(yaw), 0, scale * Math.sin(yaw) * .14, scale, 0, 0);
      c.globalAlpha = alpha * presence * (.75 + .25 * ease(z * 2.5));
      c.shadowColor = "rgba(4,22,27,.8)";
      c.shadowBlur = (3 + 2 * z) * ratio;
      c.fillStyle = i % 5 === 1 ? "#ffdaa1" : i % 5 === 3 ? "#c7efed" : "#fff5df";
      c.fillText(label, 0, 0, Math.min(330, w * .59 / scale));
      c.restore();
    }
    // Keep both buttons in the light, including when a large name passes by.
    c.globalCompositeOperation = "destination-out";
    c.globalAlpha = .92;
    c.fillStyle = "#000";
    for (const { x, y } of controls) {
      c.beginPath();
      c.arc(x, y, 22, 0, TAU);
      c.fill();
    }
    c.restore();
  }
  return { dwell, clear, paint };
}
