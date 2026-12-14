import assert from "node:assert/strict";
import test from "node:test";
import { clockDwell, clockPivot, flight } from "../app/clock-fountain.ts";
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
  dwell.touch(22);
  dwell.leave();
  assert.equal(dwell.age(25), 0, "a tap does not require holding the screen");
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
