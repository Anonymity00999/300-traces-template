import assert from "node:assert/strict";
import test from "node:test";
import { bitmapSize, brushDiameter, keyStep, position, revealProgress } from "../app/scratch-surface.ts";

test("the wax bitmap follows its container and caps the backing store on high-DPI displays", () => {
  assert.deepEqual(bitmapSize({ width: 1000, height: 556 }, 2), { width: 2000, height: 1112 });
  assert.deepEqual(bitmapSize({ width: 340, height: 260 }, 3), { width: 850, height: 650 });
  const large = bitmapSize({ width: 2560, height: 1440 }, 4);
  assert.ok(large.width * large.height <= 2_400_000);
  assert.ok(Math.abs(large.width / large.height - 16 / 9) < 0.003);
});

test("arrow strokes move equally far on both axes after rotation and overlap adjacent rows", () => {
  for (const size of [
    { width: 340, height: 262 },
    { width: 1000, height: 556 },
  ]) {
    const origin = position(0.5, 0.5);
    const right = keyStep(origin, { x: 1, y: 0 }, size);
    const down = keyStep(origin, { x: 0, y: 1 }, size);
    const dx = (right.x - origin.x) * size.width;
    const dy = (down.y - origin.y) * size.height;
    assert.ok(Math.abs(dx - dy) < 1e-6);
    assert.ok(dx > 0 && dx < brushDiameter(size));
    assert.ok(brushDiameter(size, 0.9) > brushDiameter(size, 0.1));
    assert.deepEqual(keyStep(position(1, 0), { x: 1, y: -1 }, size), { x: 1, y: 0 });
  }
});

test("a film unlocks at 42% distinct cleared surface, independent of colour or display scale", () => {
  const rgba = new Uint8ClampedArray(100 * 4);
  assert.equal(revealProgress(rgba), 0);
  rgba.fill(255, 0, 41 * 4);
  assert.ok(revealProgress(rgba) < 1);
  rgba[42 * 4 - 1] = 255;
  assert.equal(revealProgress(rgba), 1);
  rgba.fill(255);
  assert.equal(revealProgress(rgba), 1);
});
