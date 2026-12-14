import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { clockDwell, clockPivot, flight, createNameFountain, fountainScore } from "../app/clock-fountain.ts";
import { spatialClockFrame, projectClockPoint } from "../app/spatial-clock.ts";

test("a deliberate hold releases the names after three visible seconds", () => {
  const dwell = clockDwell();
  dwell.aim(12, 25, 1);
  dwell.aim(13, 25, 3);
  assert.ok(dwell.age(3.99) < 0);
  assert.equal(dwell.age(4), 0);
  dwell.leave();
  dwell.aim(50, 70, 6);
  assert.equal(dwell.age(6), 2);
  dwell.reset();
  assert.equal(dwell.age(5000), -Infinity);
});

test("crossing the clock or moving across its face cancels a pending release", () => {
  const dwell = clockDwell();
  dwell.aim(1, 2, 0);
  dwell.aim(30, 20, 2.8);
  assert.ok(dwell.age(4) < 0);
  dwell.leave();
  assert.equal(dwell.age(20), -Infinity);
  dwell.activate(22, "keyboard");
  dwell.leave();
  assert.equal(dwell.age(25), 0, "keyboard activation retains the three-second build-up");
});

test("the projected spindle matches the glass, including the tilted neutral position", () => {
  for (const t of [0, 2, 180, 1000]) {
    const {breath} = spatialClockFrame(t);
    assert.deepEqual(clockPivot(.2,.3,10,0,.11,.07,breath),projectClockPoint(0,0,.11,.07,breath));
    const [x,y]=clockPivot(.25,-.3,1,.7,.11,.07,breath);
    assert.ok(x>210 && x<390 && y>230 && y<410);
  }
});

test("names travel out in depth across all four quadrants, with a reproducible paused pose", () => {
  for (const [w,h] of [[390,844],[1440,900]]) {
    const origin={x:w*.72,y:h*.5}, scene={origin,w,h,hands:spatialClockFrame(15),turn:0};
    const corners=new Set();
    for (let i=0;i<70;i++) {
      const start=flight(scene,i,0);
      assert.equal(start.x,origin.x);
      assert.equal(start.y,origin.y);
      const near=flight(scene,i,.84);
      assert.ok(near.z>start.z && near.size>2*start.size);
      assert.deepEqual(near,flight(scene,i,.84));
      for(let n=1;n<=50;n++) {
        const {x,y,alpha,tilt,yaw,size}=flight(scene,i,n/50);
        assert.ok([x,y,alpha,tilt,yaw,size].every(Number.isFinite));
        if(x>0 && x<w && y>0 && y<h && Math.abs(x-w/2)>.21*w && Math.abs(y-h/2)>.21*h)
          corners.add(String(x<w/2)+String(y<h/2));
      }
    }
    assert.equal(corners.size,4);
  }
});

test("the public roster is complete once per lap and repeated only after a full turn", async () => {
  const archive = (await Promise.all([0, 1, 2].map(async i =>
    JSON.parse(await readFile(new URL(`../app/data/trace-data-${i}.json`, import.meta.url), "utf8")),
  ))).flat();
  const names = archive.map(entry => entry.author?.trim()).filter(name => name && !/^(null|undefined)$/i.test(name));
  const roster = new Set(names);
  assert.ok(roster.size > 0);
  for (const width of [320, 390, 768, 1440]) {
    const { cues, end } = fountainScore(Object.freeze(names), width, () => .37);
    const first = cues.slice(0, roster.size), second = cues.slice(roster.size);
    assert.equal(cues.length, roster.size * 2);
    for (const lap of [first, second]) {
      assert.deepEqual(new Set(lap.map(cue => cue.label)), roster);
    }
    assert.equal(cues[0].at, 0);
    assert.ok(cues.every((cue, i) => !i || cue.at > cues[i - 1].at));
    assert.ok(second[0].at - first.at(-1).at > .9, "allow a breath between laps");
    for (const { label, at } of first) {
      assert.ok(second.find(item => item.label === label).at - at >= 5.99);
    }
    assert.ok(Math.abs(end - cues.at(-1).at - 6.5) < 1e-9);
  }
});

test("empty and tiny archives never emit blank or overlapping duplicate names", () => {
  assert.equal(fountainScore(["   "], 390), null);
  const { cues } = fountainScore([" Étoile ", "E\u0301toile", "", "Étoile"], 320);
  assert.deepEqual(cues, [{label: "Étoile", at: 0}, {label: "Étoile", at: 6}]);
});

test("finishing while hovering requires a new entrance or explicit replay", () => {
  const dwell = clockDwell();
  dwell.aim(12, 25, 1);
  assert.equal(dwell.age(4), 0);
  dwell.reset(true);
  dwell.aim(13, 24, 35);
  assert.equal(dwell.age(70), -Infinity);
  dwell.leave();
  dwell.aim(10, 25, 71);
  assert.equal(dwell.age(74), 0);
  dwell.leave(); // moved over to the controls before the end
  dwell.reset(true);
  dwell.aim(10, 25, 102);
  assert.equal(dwell.age(105), 0);
  dwell.reset(true);
  dwell.activate(140, "keyboard");
  assert.equal(dwell.age(143), 0);
});

test("the drawn sequence tolerates late data, resize and refresh, fades, then releases its canvas", t => {
  const original = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 1;
  t.after(() => {
    if (original === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = original;
  });
  const names = Array.from({length:70}, (_,i) => "name " + i);
  const seen = new Map();
  let time, x, y, veil;
  const scene = {w:1440, h:900, origin:{x:960,y:450}, hands:spatialClockFrame(0), turn:0};
  const noop = () => {};
  const surface = {
    setTransform:noop, clearRect:noop, save:noop, restore:noop, transform:noop, rotate:noop,
    beginPath:noop, arc:noop, fill:noop, moveTo:noop, quadraticCurveTo:noop, stroke:noop,
    createRadialGradient: () => ({addColorStop:noop}),
    translate(px, py) { x=px; y=py; },
    fillRect() { veil = this.globalAlpha; },
    fillText(label) {
      if (this.globalAlpha < .3 || x < 0 || x > scene.w || y < 0 || y > scene.h) return;
      const times = seen.get(label) || [];
      if (!times.length || time - times.at(-1) > 6) times.push(time);
      seen.set(label, times);
    },
  };
  const canvas = {width:0, height:0, hidden:true, getContext:() => surface};
  const fountain = createNameFountain(canvas);
  fountain.dwell.activate(0, "keyboard");
  function draw(when, roster) {
    time = when;
    scene.hands = spatialClockFrame(when);
    fountain.paint(fountain.dwell.age(when), roster, scene, []);
  }
  draw(8, []);
  assert.ok(canvas.hidden);
  const { end } = fountainScore(names, scene.w);
  for (let i=0; i<Math.floor(end * 20); i++) {
    if (i === 128) {
      scene.w = 390;
      scene.origin.x = 195;
    }
    draw(9 + i/20, i === 0 ? names : ["replacement"]);
    if (i === 180) assert.equal(veil, 1);
  }
  assert.deepEqual(new Set(seen.keys()), new Set(names));
  assert.ok([...seen.values()].every(times => times.length === 2));
  assert.ok(veil > 0 && veil < .01 && !canvas.hidden);
  draw(9 + end + .01, names);
  assert.ok(canvas.hidden && canvas.width === 0 && canvas.height === 0);
  draw(120, names);
  assert.ok(canvas.hidden);
  fountain.dwell.activate(150, "keyboard");
  draw(153, ["replacement"]);
  assert.equal(canvas.hidden, false);
  fountain.clear();
  assert.ok(canvas.hidden && canvas.width === 0);
});
