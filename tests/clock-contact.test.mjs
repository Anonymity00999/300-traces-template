import test from 'node:test';
import assert from 'node:assert/strict';
import { createClockEcho, CLOCK_CONTACT_COPY } from '../app/clock-contact.ts';

function fixture(state = 'running') {
  const oscillators = [], gains = [];
  const param = () => ({ values: [], setValueAtTime(v,t) { this.values.push([v,t]); }, linearRampToValueAtTime(v,t) { this.values.push([v,t]); }, exponentialRampToValueAtTime(v,t) { this.values.push([v,t]); } });
  const context = { state, currentTime: 10, destination: {}, closes: 0, resumes: 0,
    async resume() { this.resumes++; this.state = 'running'; }, async close() { this.closes++; this.state = 'closed'; },
    createOscillator() { const node = { frequency: param(), disconnected: 0, stops: [], connect() {}, disconnect() { this.disconnected++; }, start(t) { this.started = t; }, stop(t) { this.stops.push(t); } }; oscillators.push(node); return node; },
    createGain() { const node = { gain: param(), disconnected: 0, connect() {}, disconnect() { this.disconnected++; } }; gains.push(node); return node; },
  };
  let creations = 0;
  return { context, oscillators, gains, echo: createClockEcho(() => { creations++; return context; }), get creations() { return creations; } };
}

test('clock resonance is gesture-lazy, quiet, short, reusable and cannot overlap itself', async () => {
  const f = fixture(); assert.equal(f.creations, 0);
  assert.equal(await f.echo.play(), true); assert.equal(f.creations, 1);
  assert.equal(f.oscillators.length, 3);
  assert.equal(await f.echo.play(), false); assert.equal(f.oscillators.length, 3);
  const peak = f.gains.reduce((sum, node) => sum + Math.max(...node.gain.values.map(([v]) => v)), 0);
  assert.ok(peak < .06);
  for (const node of f.oscillators) { assert.equal(node.started, 10); assert.equal(node.stops[0], 11.42); node.onended(); }
  assert.equal(await f.echo.play(), true); assert.equal(f.creations, 1);
  f.echo.dispose(); assert.equal(f.context.closes, 1); assert.equal(await f.echo.play(), false);
});

test('pending resume is single-flight and cancellation prevents a late hidden-page echo', async () => {
  const f = fixture('suspended'); let finish;
  f.context.resume = () => new Promise(resolve => { finish = () => { f.context.state = 'running'; resolve(); }; });
  const pending = f.echo.play(); assert.equal(await f.echo.play(), false);
  f.echo.stop(); finish(); assert.equal(await pending, false); assert.equal(f.oscillators.length, 0);
  f.echo.dispose();
});

test('unsupported or denied audio fails quietly without breaking clock contact', async () => {
  const absent = createClockEcho(() => { throw new Error('unsupported'); });
  assert.equal(await absent.play(), false); absent.dispose();
  const f = fixture('suspended'); f.context.resume = async () => { throw new Error('denied'); };
  assert.equal(await f.echo.play(), false); assert.equal(f.oscillators.length, 0); f.echo.dispose();
});

test('a browser that leaves audio activation pending cannot leave the visitor without feedback', async () => {
  const f = fixture('suspended'); f.context.resume = () => new Promise(() => {});
  assert.equal(await f.echo.play(), false); assert.equal(f.oscillators.length, 0); f.echo.dispose();
});

test('stopping an active echo disconnects every oscillator and permits a new deliberate contact', async () => {
  const f = fixture(); await f.echo.play(); f.echo.stop();
  assert.ok(f.oscillators.every(node => node.disconnected === 1 && node.stops.length === 2));
  assert.ok(f.gains.every(node => node.disconnected === 1));
  assert.equal(await f.echo.play(), true); f.echo.dispose();
});

test('clock contact names and physical descriptions are paired, with no interpretation or licence prose', () => {
  assert.deepEqual(Object.keys(CLOCK_CONTACT_COPY.zh), Object.keys(CLOCK_CONTACT_COPY.en));
  for (const copy of Object.values(CLOCK_CONTACT_COPY)) for (const text of Object.values(copy)) assert.ok(text.trim().length);
  assert.match(CLOCK_CONTACT_COPY.en.description, /figure-eight/);
  assert.doesNotMatch(JSON.stringify(CLOCK_CONTACT_COPY), /CC BY|托管|server|soul|灵魂/);
});
