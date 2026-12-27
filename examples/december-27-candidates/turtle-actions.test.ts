import assert from 'node:assert/strict';
import {turtleActionAt,createTurtleActionController} from './turtle-actions.ts';
const close=(a:number,b:number,eps=1e-8)=>Math.abs(a-b)<eps;
const numbers=['along','water','buoyancy','paddle','retract','curiosity','ripple'] as const;
for(const t of [NaN,Infinity,-Infinity,-1,0,36,72]) for(const k of numbers) assert.equal(turtleActionAt(t)[k],0,`${t}/${k}`);
assert.deepEqual(turtleActionAt(36),turtleActionAt(0));
assert.equal(turtleActionAt(8).phase,'observe');
assert.equal(turtleActionAt(15).phase,'swim');
assert.equal(turtleActionAt(27).retract,1);
assert.ok(turtleActionAt(30).retract<1 && turtleActionAt(30).curiosity>0);
let max=0;
for(let frame=0;frame<=3600;frame++) {
 const t=frame/100,a=turtleActionAt(t),b=turtleActionAt(t+.01);
 for(const k of numbers){assert.ok(Number.isFinite(a[k]));max=Math.max(max,Math.abs(a[k]-b[k]));}
 assert.ok(a.along>=-1 && a.along<=.25);
 assert.ok(a.water>=0 && a.water<=1 && a.ripple>=0 && a.ripple<=1 && a.retract>=0 && a.retract<=1);
 assert.ok(Math.abs(a.paddle)<=1);
}
assert.ok(max<.06,`smooth motion; max delta ${max}`);
const run=createTurtleActionController(); let a;
for(let i=0;i<1500;i++)a=run.step(.01,true);
assert.ok(a && a.water>.5);
assert.deepEqual(run.step(999,true,true),a); // no invisible time advance
const first=run.step(.01,false);assert.ok(Math.abs(first.water-a.water)<.01);
for(let i=0;i<100;i++)a=run.step(.01,false);
assert.ok(a && numbers.every(k=>close(a[k],0)));
for(let i=0;i<199;i++)a=run.step(.01,true); // cooldown
assert.ok(a && numbers.every(k=>close(a[k],0)));
assert.deepEqual(run.step(-999,false,true),a);
console.log(`PASS 3601 pose samples, phase/bounds/loop continuity, pause/cooldown/fade: max 10 ms delta ${max.toFixed(5)}`);
