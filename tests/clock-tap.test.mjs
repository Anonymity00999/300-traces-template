import test from "node:test";
import assert from "node:assert/strict";
import { clockDwell, clockTaps } from "../app/clock-fountain.ts";

const point = (timeStamp, pointerId = 1, clientX = 90, clientY = 120) =>
  ({ pointerId, timeStamp, clientX, clientY, isPrimary: true, button: 0 });

function tap(taps, time, pointer = 1, duration = 60) {
  taps.down(point(time, pointer));
  return taps.up(point(time + duration, pointer));
}

test("each real tap counts once and the third triggers on release, without another wait", () => {
  const taps = clockTaps();
  const dwell = clockDwell();
  const clock = time => {
    if (tap(taps, time) === 3) dwell.activate(7, "triple-tap");
    dwell.leave(); // implicit touch pointerleave follows pointerup
    return dwell.age(7);
  };
  assert.equal(clock(50), -Infinity);
  assert.equal(clock(210), -Infinity);
  assert.equal(clock(390), 0);
  assert.equal(dwell.age(7.5), 0.5);
  assert.equal(taps.up(point(470)), 0, "repeated release cannot start another gesture");
  assert.equal(tap(taps, 550), 1);
  dwell.activate(9, "triple-tap");
  assert.equal(dwell.age(10), 3, "the animation in progress must not restart");
});

test("the gap is measured between releases and accepts different pointer ids", () => {
  const taps = clockTaps();
  assert.equal(tap(taps, 1, 7), 1);
  assert.equal(tap(taps, 651, 9), 2);
  assert.equal(tap(taps, 1302, 12), 1);
  assert.equal(tap(taps, 1500, 16), 2);
  assert.equal(tap(taps, 1600, 17), 3);
});

test("pinch, drag, long press, interrupted tapping and a secondary button all break a sequence", () => {
  for (const interrupt of [
    t => { t.down(point(300)); t.down({ ...point(320, 2), isPrimary: false }); },
    t => { t.down(point(300)); t.move(point(335, 1, 94, 150)); },
    t => { t.down(point(300)); assert.equal(t.up(point(345, 1, 115)), 0); },
    t => { assert.equal(tap(t, 300, 1, 510), 0); },
    t => { t.down(point(300)); t.cancel(); },
    t => { t.down({ ...point(300), button: 2 }); },
  ]) {
    const taps = clockTaps();
    assert.equal(tap(taps, 1), 1);
    assert.equal(tap(taps, 180), 2);
    interrupt(taps);
    assert.equal(taps.up(point(840)), 0);
    assert.equal(tap(taps, 850), 1);
  }
});

test("mouse hover still takes three seconds, even on a touch-capable display", () => {
  const dwell = clockDwell();
  dwell.aim(10, 20, 1);
  dwell.aim(12, 21, 2);
  assert.equal(dwell.age(3.75), -0.25);
  assert.equal(dwell.age(4), 0);
  dwell.reset(true);
  dwell.aim(11, 19, 8);
  assert.equal(dwell.age(20), -Infinity);
  dwell.leave();
  dwell.aim(10, 20, 25);
  assert.equal(dwell.age(28), 0);
});
