import { listenMedia, mediaQuery } from "./browser-support.ts";
// A point is a fraction of the whole surface. No device pixels or visitor
// coordinates are persisted beyond this mounted interaction.
export type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Context = CanvasRenderingContext2D;

export const REVEAL_THRESHOLD = 0.42;
const MAX_PIXELS = 2_400_000;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function position(x: number, y: number): Point {
  return { x: clamp(x), y: clamp(y) };
}

export function bitmapSize({ width, height }: Size, dpr: number): Size {
  const scale = Math.min(Math.max(1, dpr || 1), 2.5, Math.sqrt(MAX_PIXELS / (width * height)));
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

export function brushDiameter({ width, height }: Size, pressure = 0.5) {
  const size = Math.min(width, height) * 0.13;
  return Math.max(32, Math.min(72, size)) * (0.78 + 0.44 * clamp(pressure));
}

export function keyStep(point: Point, direction: Point, size: Size): Point {
  const distance = brushDiameter(size) * 0.58;
  return position(
    point.x + (direction.x * distance) / size.width,
    point.y + (direction.y * distance) / size.height,
  );
}

export function revealProgress(pixels: Uint8ClampedArray) {
  let removed = 0;
  // The mask stores *removed* wax. Repeat passes over the same spot count once.
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 155) removed++;
  return Math.min(1, removed / (pixels.length / 4) / REVEAL_THRESHOLD);
}

function randomFrom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** A small reusable, deterministic grain tile. Never read back the full stage. */
function makeGrain() {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 256;
  const ctx = tile.getContext("2d");
  if (!ctx) return tile;
  const random = randomFrom(8713);
  const pixels = ctx.createImageData(tile.width, tile.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const light = random() > 0.5;
    pixels.data[i] = light ? 255 : 43;
    pixels.data[i + 1] = light ? 249 : 64;
    pixels.data[i + 2] = light ? 221 : 65;
    pixels.data[i + 3] = Math.floor(random() ** 3 * 39);
  }
  ctx.putImageData(pixels, 0, 0);
  return tile;
}

function paintWax(ctx: Context, tile: HTMLCanvasElement) {
  const { width: w, height: h } = ctx.canvas;
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, "#718c92");
  base.addColorStop(0.47, "#94a7a5");
  base.addColorStop(0.78, "#b6b7a7");
  base.addColorStop(1, "#c8b395");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(0.7 * w, 0.36 * h, 0, 0.7 * w, 0.36 * h, w * 0.52);
  glow.addColorStop(0, "rgba(255, 242, 201, .27)");
  glow.addColorStop(1, "rgba(255, 242, 201, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Long, uneven streaks leave a slight ridge along each pass of the wax.
  const random = randomFrom(1442);
  for (let i = 0; i < 130; i++) {
    const y = random() * 1.3 - 0.12;
    ctx.beginPath();
    ctx.moveTo(0, h * y);
    ctx.bezierCurveTo(
      w * 0.37,
      h * (y - 0.19),
      w * 0.52,
      h * (y + 0.17),
      w,
      h * (y - 0.16 + random() * 0.05),
    );
    ctx.strokeStyle = i % 3 === 0 ? "#334b5109" : "#ffefcc0d";
    ctx.lineWidth = Math.max(0.65, random() ** 3 * h * 0.018);
    ctx.stroke();
  }
  const grain = ctx.createPattern(tile, "repeat");
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, w, h);
  }
}

function rub(ctx: Context, size: Size, from: Point, to: Point, diameter: number, remove: boolean) {
  const ax = from.x * size.width,
    ay = from.y * size.height;
  const bx = to.x * size.width,
    by = to.y * size.height;
  const dx = bx - ax,
    dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length < 0.2) return;

  ctx.save();
  // Both surfaces draw in CSS coordinates so the tip stays round at any aspect ratio.
  ctx.setTransform(ctx.canvas.width / size.width, 0, 0, ctx.canvas.height / size.height, 0, 0);
  ctx.globalCompositeOperation = remove ? "destination-out" : "source-over";
  ctx.lineCap = "round";
  ctx.strokeStyle = ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineWidth = diameter * 1.13;
  ctx.globalAlpha = 0.19;
  ctx.stroke();
  ctx.lineWidth = diameter;
  ctx.globalAlpha = 1;
  ctx.stroke();

  // Tiny pits at the two edges break up the otherwise perfectly uniform brush.
  const random = randomFrom(Math.floor(ax * 179 + ay * 397));
  const nx = -dy / length,
    ny = dx / length;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  for (let i = 0; i < length; i += 1.15) {
    const offset = (random() < 0.5 ? -1 : 1) * diameter * (0.46 + random() * 0.18);
    const x = ax + (dx * i) / length + nx * offset;
    const y = ay + (dy * i) / length + ny * offset;
    const r = diameter * (0.005 + random() * 0.027);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

function offscreen(width: number, height: number, frequentReads = false) {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  return surface.getContext("2d", { willReadFrequently: frequentReads });
}

export function createScratchSurface(canvas: HTMLCanvasElement) {
  const visible = canvas.getContext("2d");
  const mask = offscreen(1280, 864);
  const sample = offscreen(108, 72, true);
  if (!visible || !mask || !sample) return null;
  const grain = makeGrain();
  let size = { width: 1, height: 1 };

  let painted = false;
  const resize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    size = { width, height };
    const bitmap = bitmapSize(size, window.devicePixelRatio);
    if (canvas.width === bitmap.width && canvas.height === bitmap.height && painted) return;
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    paintWax(visible, grain);
    visible.save();
    visible.globalCompositeOperation = "destination-out";
    visible.drawImage(mask.canvas, 0, 0, canvas.width, canvas.height);
    visible.restore();
    painted = true;
  };

  // This mask never changes resolution or undergoes successive resampling.
  // Only the disposable cover is redrawn on resize, rotation or a DPR change.
  resize();
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  observer?.observe(canvas);
  window.addEventListener("resize", resize);
  let stopRatio = watchRatio();
  function watchRatio(): () => void {
    const screen = mediaQuery(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    return listenMedia(screen, () => {
      stopRatio();
      resize();
      stopRatio = watchRatio();
    });
  }

  return {
    scratch(from: Point, to: Point, pressure = 0.5) {
      const diameter = brushDiameter(size, pressure);
      rub(mask, size, from, to, diameter, false);
      rub(visible, size, from, to, diameter, true);
    },
    step(from: Point, direction: Point) {
      return keyStep(from, direction, size);
    },
    progress() {
      const { width, height } = sample.canvas;
      sample.clearRect(0, 0, width, height);
      sample.drawImage(mask.canvas, 0, 0, width, height);
      return revealProgress(sample.getImageData(0, 0, width, height).data);
    },
    dispose() {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      stopRatio();
    },
  };
}
