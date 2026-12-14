// One short canvas sequence, loaded only on a new milestone or an explicit replay.
// Coordinates are in a 600 × 268 field, with the origin just above the water.
import type { Milestone } from "./completion";

type Ink = string | CanvasGradient;
type Ctx = CanvasRenderingContext2D;
type Scene = (ctx: Ctx, t: number) => void;
const { PI, sin, cos, pow } = Math;
const tau = PI * 2;
const gold = "#ffdb89",
  light = "#fff8da",
  foam = "#90e8df",
  deep = "#123942",
  peach = "#ffa974";
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const rise = (v: number) => 1 - pow(1 - clamp(v), 3);
const noise = (i: number) =>
  (((Math.sin(321.7 * i + 12.3) * 8732.8) % 1) + 1) % 1;

function paint(c: Ctx, ink: Ink, pen = 0) {
  if (pen) {
    c.strokeStyle = ink;
    c.lineWidth = pen;
    c.stroke();
  } else {
    c.fillStyle = ink;
    c.fill();
  }
}

function oval(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: Ink,
  pen = 0,
) {
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, tau);
  paint(c, ink, pen);
}

function path(c: Ctx, points: number[], ink: Ink, pen = 0) {
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  paint(c, ink, pen);
}

function glow(c: Ctx, x: number, y: number, r: number, ink: string) {
  const haze = c.createRadialGradient(x, y, 0, x, y, r);
  haze.addColorStop(0, ink);
  haze.addColorStop(1, ink.slice(0, 7) + "00");
  oval(c, x, y, r, r, haze);
}

function star(c: Ctx, x: number, y: number, r: number, ink: string) {
  const a = r * 0.18;
  path(
    c,
    [
      x,
      y - r,
      x + a,
      y - a,
      x + r * 0.74,
      y,
      x + a,
      y + a,
      x,
      y + r,
      x - a,
      y + a,
      x - r * 0.74,
      y,
      x - a,
      y - a,
    ],
    ink,
  );
}

function birds(c: Ctx, t: number) {
  for (let i = 0; i < 3; i++) {
    const x = t * 176 - 124 - i * 22,
      y = -56 + 12 * sin(i * 2 + t * 4);
    const flap = 5 * sin(24 * t + i) - 3;
    c.beginPath();
    c.moveTo(x - 10, y + flap);
    c.quadraticCurveTo(x - 4, y - 3, x, y);
    c.quadraticCurveTo(x + 4, y - 3, x + 10, y + flap);
    paint(c, light, 1.6);
  }
}

// The seeds travel on different time curves, opening into a single dandelion.
const seeds: Scene = (c, t) => {
  const y = -7 - 15 * rise(t * 3);
  glow(c, 0, y, 88, "#f6b64966");
  for (let i = 0; i < 56; i++) {
    const a = i * 2.4 + t * 0.46;
    const release = rise((t - 0.46 - noise(i) * 0.32) * 2.8);
    const r = rise(t * 3.4 - noise(i) * 0.56) * (24 + noise(i + 46) * 36);
    const x = cos(a) * r * 1.16,
      dy = sin(a) * r;
    path(c, [0, y, x, dy + y], "#ffdfa566", 0.8);
    const px = x * (1 + release * 0.95) + 85 * release,
      py = y + dy * (1 + release * 0.25) - 27 * release;
    path(c, [px - 6 * cos(a), py - 6 * sin(a), px, py], gold, 1);
    if (i % 5 === 0) star(c, px, py, 6 + 2 * sin(19 * t + i), light);
    else oval(c, px, py, 1.8, 1.8, i % 2 ? light : gold);
  }
  star(c, 0, y, 12, light);
};

// A book unfurls from its spine. The upper leaves turn independently.
const pages: Scene = (c, t) => {
  c.save();
  c.translate(0, 40 + sin(t * tau) * 4);
  for (const d of [-1, 1]) {
    c.save();
    c.scale(d * rise(5 * t), 1);
    for (let i = 0; i < 4; i++) {
      const h = i * 5;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(45, -29 - h, 99, -15 - h);
      c.lineTo(96, -72 - h);
      c.quadraticCurveTo(45, -91 - h, 0, -61);
      c.closePath();
      paint(c, [gold, deep, foam, "#f9edd4"][i]);
      paint(c, "#265156", 1);
    }
    for (let i = 0; i < 5; i++) {
      const y = i * 8 - 58;
      c.beginPath();
      c.moveTo(12, y);
      c.quadraticCurveTo(38, y - 17, 82, y - 13);
      paint(c, "#93704d99", 1.4);
    }
    c.restore();
  }
  for (let i = 0; i < 3; i++) {
    const a = PI * clamp((t * 1.65 - 0.13 * i - 0.07) * 1.05);
    const x = cos(a) * 88,
      y = -27 - sin(a) * 43;
    c.beginPath();
    c.moveTo(0, -60);
    c.quadraticCurveTo(x * 0.45, y - 54, x, y - 60);
    c.lineTo(x, y);
    c.quadraticCurveTo(x * 0.45, y + 1, 0, 0);
    paint(c, i % 2 ? "#d0e1d9" : light);
    paint(c, "#968353a6", 1);
  }
  c.restore();
  birds(c, t);
};

// Two fish swim in opposite directions on the same orbit.
const reply: Scene = (c, t) => {
  c.save();
  c.translate(0, -9);
  c.rotate(-0.28);
  for (let j = 0; j < 2; j++) {
    const a = t * tau * 0.92 + j * PI;
    for (let i = 0; i < 32; i++) {
      const trail = a - i * 0.055;
      oval(
        c,
        107 * cos(trail),
        52 * sin(trail),
        (33 - i) * 0.08,
        (33 - i) * 0.08,
        j ? "#7fe8e4a8" : "#ffd890bf",
      );
    }
    c.save();
    c.translate(107 * cos(a), 52 * sin(a));
    c.rotate(Math.atan2(52 * cos(a), -107 * sin(a)));
    const ink = j ? foam : gold;
    glow(c, 0, 0, 40, ink + "44");
    const tail = 7 * sin(t * 40 + j);
    path(c, [-10, 0, -41, tail - 13, -32, tail, -41, tail + 13], ink);
    path(c, [8, 0, -11, -18, -10, 0, -11, 18], ink + "bd");
    oval(c, 0, 0, 24, 10, ink);
    oval(c, 15, -3, 2, 2, deep);
    oval(c, 2, 3, 7, 4, j ? "#4da3ab" : "#ed8553");
    c.restore();
  }
  c.restore();
  for (let i = 0; i < 3; i++) {
    const f = (2 * t + i / 3) % 1;
    oval(c, 0, -5, 1 + f * 75, 1 + f * 22, `rgba(254,244,200,${1 - f})`, 1.5);
  }
};

function landscape(c: Ctx, t: number) {
  const sky = c.createLinearGradient(0, -50, 0, 46);
  sky.addColorStop(0, "#337484");
  sky.addColorStop(0.54, "#ffb583");
  sky.addColorStop(1, "#fff0b1");
  c.fillStyle = sky;
  c.fillRect(-81, -51, 162, 102);
  const x = 22 - 16 * t,
    y = 5 - 24 * rise(t * 2);
  glow(c, x, y, 38, "#ffd47bd6");
  oval(c, x, y, 14, 14, light);
  for (const d of [-1, 1]) {
    c.save();
    c.scale(d, 1);
    path(
      c,
      [-80, 45, -80, -15, -54, -27 + 11 * d, -40, -2, -29, -8, 1, 16, 64, 44],
      d > 0 ? "#254655" : "#547778",
    );
    c.restore();
  }
  c.fillStyle = "#44808a";
  c.fillRect(-80, 19, 160, 33);
  for (let i = 0; i < 8; i++) {
    const p = x + 5 * sin(i + t * 24),
      w = 19 - 1.7 * i;
    path(c, [p - w, 20 + 4 * i, p + w, 20 + 4 * i], light, 1.4);
  }
}

const photo: Scene = (c, t) => {
  for (const side of [-1, 1, 0]) {
    c.save();
    const s = rise(4 * t);
    c.translate(side * (103 * s), -12 + Math.abs(side) * 14);
    c.rotate(side * (0.28 - 0.04 * sin(t * tau)) - 0.17 * (1 - s));
    c.scale(side ? 0.69 : 1, side ? 0.69 : 1);
    c.fillStyle = side ? "#ead8b5" : "#fff6df";
    c.fillRect(-88, -58, 176, 131);
    c.globalAlpha *= side ? 0.72 : rise(2.7 * t);
    landscape(c, t + 0.2 * side);
    c.restore();
  }
  star(c, 86, -57, 10 + 6 * cos(12 * t), light);
};

const week: Scene = (c, t) => {
  const end = 6 * rise(1.48 * t);
  const point = (i: number) => [42 * (i - 3), 20 - 64 * sin((i * PI) / 6)];
  c.font = "500 16px system-ui";
  c.textAlign = "center";
  for (let i = 0; i <= end; i++) {
    const [x, y] = point(i),
      [nx, ny] = point(Math.min(i + 1, end));
    path(c, [x, y, nx, ny], gold, 1.5);
    glow(c, x, y, 20, "#ffda8766");
    star(c, x, y, 7 + sin(13 * t + i) * 3, light);
    c.fillStyle = light;
    c.fillText(String(16 + i), x, y + 28);
  }
  const [x, y] = point(end);
  glow(c, x, y, 28, "#ffe29799");
  star(c, x, y, 13, light);
};

const waves: Scene = (c, t) => {
  for (let i = -36; i <= 36; i++) {
    const h =
      2 +
      46 * pow(cos((i * PI) / 74), 2) * (0.63 + 0.37 * sin(i * 1.2 + 32 * t));
    path(c, [i * 4, -7 - h, i * 4, -7 + h], "#82e7e488", 1.8);
  }
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    for (let x = -202; x <= 202; x += 2) {
      const f = cos((x * PI) / 404);
      c.lineTo(
        x,
        -7 + f * f * (28 + i * 7) * sin(x * 0.047 + 18 * t + i * 0.44),
      );
    }
    paint(c, [light, gold, peach, "#ffa97488"][i], 1.7);
  }
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 53 + 9 * sin(8 * t + i),
      y = -18 - 62 * ((2 * t + i * 0.41) % 1);
    c.save();
    c.translate(x, y);
    c.rotate(-0.27);
    oval(c, 0, 0, 5, 3.5, gold);
    path(c, [4, 0, 4, -15, 10, -10], gold, 2);
    c.restore();
  }
};

const cinema: Scene = (c, t) => {
  const curve = (x: number) => 19 * sin(x * 0.014 + 6 * t);
  for (let i = -3; i <= 3; i++) {
    const x = i * 88 - 88 * ((t * 1.96) % 1),
      y = curve(x) - 9;
    if (Math.abs(x) > 249) continue;
    c.save();
    c.globalAlpha *= clamp((251 - Math.abs(x)) / 96);
    c.translate(x, y);
    c.rotate(0.26 * cos(x * 0.014 + 6 * t));
    c.fillStyle = "#0d212e";
    c.fillRect(-46, -38, 92, 76);
    for (let j = 0; j < 8; j++) {
      c.fillStyle = "#f9d48e";
      for (const d of [-1, 1]) c.fillRect(j * 11 - 42, d * 33 - 2, 6, 4);
    }
    c.scale(0.49, 0.51);
    landscape(c, t + 0.22 * i);
    c.restore();
  }
  glow(c, 0, -6, 85, "#f9eebe50");
};

const passage: Scene = (c, t) => {
  const y = 44;
  for (let i = 3; i >= 0; i--) {
    const w = 42 + i * 15 + sin(t * 7 + i) * 3;
    c.beginPath();
    c.moveTo(-w, y);
    c.lineTo(-w, -5);
    c.arc(0, -5, w, PI, tau);
    c.lineTo(w, y);
    paint(c, i ? "#73e5df8c" : gold, i ? 1.5 : 3);
  }
  glow(c, 0, 18, 58, "#ffca72bd");
  c.save();
  c.translate(-113 + 187 * rise(t * 0.79), 42 + 3 * sin(16 * t));
  c.rotate(0.05 * cos(t * 19));
  path(c, [-46, -15, 48, -15, 21, 4, -24, 4], gold);
  path(c, [-3, -73, -3, -18, -39, -18], light);
  path(c, [2, -61, 2, -18, 29, -18], foam);
  path(c, [-3, -75, 18, -67, -3, -64], peach);
  c.restore();
};

const dawn: Scene = (c, t) => {
  const y = 56 - 73 * rise(1.27 * t);
  glow(c, 0, y, 120, "#ff9c5188");
  for (let i = 0; i < 8; i++) {
    const a = PI * (1 + i / 7),
      r = 60 + rise(t * 2) * 91;
    const x = r * cos(a),
      dy = 18 + 0.62 * r * sin(a);
    star(c, x, dy, 6 + 5 * pow(sin(t * 10 + i), 2), light);
    glow(c, x, dy, 17, "#ffea9877");
  }
  oval(c, 0, y, 51, 51, "#ffb36a");
  oval(c, 0, y - 1, 46, 46, "#fff1aa");
  birds(c, t);
  for (let i = 0; i < 13; i++) {
    const w = (52 - i * 2.9) * (0.76 + noise(i) * 0.27);
    const x = 7 * sin(23 * t + i);
    path(c, [x - w, 39 + 3 * i, x + w, 39 + 3 * i], i % 3 ? gold : light, 1.6);
  }
};

const scenes: Record<Milestone, Scene> = {
  idea: seeds,
  article: pages,
  answer: reply,
  image: photo,
  event: week,
  audio: waves,
  film: cinema,
  link: passage,
  all: dawn,
};

function frame(c: Ctx, kind: Milestone, t: number) {
  c.clearRect(-300, -123, 600, 268);
  c.save();
  const enter = rise(t * 7);
  c.globalAlpha = enter * clamp((1 - t) * 5);
  c.scale(0.78 + 0.22 * enter, 0.84 + 0.16 * enter);
  c.save();
  c.scale(2.14, 1);
  const haze = c.createRadialGradient(0, 6, 89, 0, 6, 121);
  haze.addColorStop(0, "#152e4250");
  haze.addColorStop(1, "#152e4200");
  oval(c, 0, 6, 121, 121, haze);
  c.restore();

  // A lens with a pearl edge. The small lights trace its tilted outer orbit.
  c.save();
  c.rotate(-0.06);
  oval(c, 0, -2, 260, 105, "#4b79786b", 1);
  for (let i = 0; i < 7; i++) {
    const a = 2.6 * t + i * 2.4;
    oval(c, 260 * cos(a), 105 * sin(a) - 2, 3.5, 3.5, "#b7945b");
    oval(c, 260 * cos(a) - 1, 105 * sin(a) - 3, 2, 2, light);
  }
  c.restore();
  const sky = c.createLinearGradient(0, -105, 0, 101);
  sky.addColorStop(0, "#13273f");
  sky.addColorStop(0.5, kind === "all" ? "#be7860" : "#184557");
  sky.addColorStop(0.73, kind === "all" ? "#ffbd72" : "#3b7e80");
  sky.addColorStop(0.75, "#204d58");
  sky.addColorStop(1, "#0e293b");
  oval(c, 0, 0, 231, 104, sky);
  c.save();
  c.clip();
  for (let i = 0; i < 46; i++) {
    const x = noise(i + 30) * 380 - 190,
      y = 52 + noise(i + 10) * 44;
    const w = 5 + 10 * noise(i);
    const dx = 12 * sin(i + t * 9);
    path(c, [x + dx, y, x + dx + w, y], i % 4 ? "#88dcda5e" : "#ffe59d99", 1.3);
  }
  for (let i = 0; i < 64; i++) {
    const x = (noise(i) - 0.5) * 480;
    const y = (noise(i + 70) - 0.5) * 126 - 11 + sin(5 * t + i) * 8;
    const r = (0.65 + noise(i + 100)) * (1 + 0.4 * sin(12 * t + i));
    if (i % 7 === 0) star(c, x, y, 3 * r, gold);
    else oval(c, x, y, r, r, i % 2 ? light : foam);
  }
  scenes[kind](c, t);
  for (let i = 0; i < 5; i++) {
    const f = (t * 1.48 + i / 5) % 1;
    oval(
      c,
      0,
      67,
      26 + 170 * f,
      2 + 19 * f,
      `rgba(201,253,236,${0.56 * (1 - f)})`,
      1.3,
    );
  }
  c.restore();
  const rim = c.createLinearGradient(-30, -106, 25, 106);
  rim.addColorStop(0, "#f8f2cf");
  rim.addColorStop(0.39, "#b3ece877");
  rim.addColorStop(0.73, "#8fc7bd88");
  rim.addColorStop(1, "#f5e3c4");
  oval(c, 0, 0, 231, 104, rim, 2.6);
  oval(c, 0, 0, 225, 99, "#f5fff43f", 1.1);
  c.beginPath();
  c.ellipse(0, 0, 221, 95, 0, 3.77, 4.49);
  paint(c, "#fffef999", 2.2);
  for (const side of [-1, 1]) {
    star(c, side * 242, -16 + sin(t * 8 + side) * 12, 11, "#b3874b");
    star(c, side * 265, 20 + cos(t * 9 + side) * 5, 6, "#508485");
  }
  c.restore();
}

// The monitor's refresh rate and a phone's pixel density should not multiply
// the work. No RAF, image, offscreen buffer or event listener survives a scene.
export function play(
  canvas: HTMLCanvasElement,
  kind: Milestone,
  duration: number,
) {
  const c = canvas.getContext("2d");
  if (!c) return;
  const scale = Math.min(
    1.5,
    Math.max(
      1,
      ((canvas.parentElement?.clientWidth || 600) * devicePixelRatio) / 600,
    ),
  );
  canvas.width = Math.round(600 * scale);
  canvas.height = Math.round(268 * scale);
  c.setTransform(scale, 0, 0, scale, 300 * scale, 123 * scale);
  c.lineCap = "round";
  c.lineJoin = "round";
  canvas.dataset.painted = "true";
  const start = performance.now();
  let id = 0,
    last = -1;
  function tick(now: number) {
    const elapsed = Math.max(0, now - start);
    const index = Math.floor(elapsed * 0.03);
    if (index !== last) {
      frame(c!, kind, Math.min(1, (elapsed + 8) / duration));
      last = index;
    }
    if (elapsed < duration) id = requestAnimationFrame(tick);
  }
  tick(start);
  return () => cancelAnimationFrame(id);
}
