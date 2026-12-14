import test from "node:test";
import assert from "node:assert/strict";
import { listenMedia, mediaQuery, observeSize, observeVisibility, scrollToBlock } from "../app/browser-support.ts";

function browser(t, globals) {
  for (const [name, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => saved ? Object.defineProperty(globalThis, name, saved) : delete globalThis[name]);
  }
}

test("motion changes work with EventTarget, legacy MediaQueryList and no matchMedia", t => {
  browser(t, { window: {} });
  assert.equal(mediaQuery("(hover: hover)"), null);
  const calls = [];
  const change = () => calls.push(true);
  listenMedia(null, change)();
  const current = new EventTarget();
  const stop = listenMedia(current, change);
  current.dispatchEvent(new Event("change"));
  stop();
  current.dispatchEvent(new Event("change"));
  const listeners = new Set();
  const legacy = { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) };
  window.matchMedia = () => legacy;
  const stopLegacy = listenMedia(mediaQuery("(hover: hover)"), change);
  listeners.forEach(fn => fn());
  stopLegacy();
  assert.equal(listeners.size, 0);
  assert.equal(calls.length, 2);
});

test("without observers, scrolling is batched, ignores unchanged visibility and stops on unmount", t => {
  const pending = new Map();
  let id = 0;
  const frame = () => {
    assert.equal(pending.size, 1);
    const fn = pending.get(id);
    pending.clear();
    fn();
  };
  browser(t, {
    IntersectionObserver: undefined, ResizeObserver: undefined,
    window: Object.assign(new EventTarget(), { innerWidth: 320, innerHeight: 700 }),
    document: new EventTarget(),
    requestAnimationFrame: fn => { pending.set(++id, fn); return id; },
    cancelAnimationFrame: key => pending.delete(key),
  });
  const rect = { left: 0, right: 320, top: 770, bottom: 910 };
  const element = { getBoundingClientRect: () => rect };
  const samples = [];
  let resizes = 0;
  const stop = observeVisibility(element, v => samples.push(v), 64);
  const stopSize = observeSize(element, () => resizes++);
  assert.deepEqual(samples, []);
  frame();
  rect.top = 745;
  window.dispatchEvent(new Event("scroll"));
  window.dispatchEvent(new Event("scroll"));
  frame();
  window.dispatchEvent(new Event("resize"));
  frame();
  rect.right = -1;
  document.dispatchEvent(new Event("visibilitychange"));
  frame();
  assert.deepEqual(samples, [false, true, false]);
  window.dispatchEvent(new Event("scroll"));
  stop();
  stopSize();
  window.dispatchEvent(new Event("resize"));
  window.dispatchEvent(new Event("scroll"));
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(pending.size, 0);
  assert.equal(resizes, 1);
});

test("native observers respect the approach margin and disconnect independently", t => {
  const active = new Set();
  class Observer {
    constructor(callback, options) { this.callback = callback; this.options = options; }
    observe(element) { this.element = element; active.add(this); }
    disconnect() { active.delete(this); }
  }
  browser(t, { IntersectionObserver: Observer, ResizeObserver: Observer });
  const element = {};
  let visible, resized;
  const stop = observeVisibility(element, v => { visible = v; }, 64);
  const stopSize = observeSize(element, () => { resized = true; });
  const [view, size] = active;
  assert.equal(view.element, element);
  assert.equal(view.options.rootMargin, "64px 0px");
  view.callback([{ isIntersecting: false }, { isIntersecting: true }]);
  assert.equal(visible, true);
  stop();
  assert.equal(active.size, 1);
  size.callback();
  assert.equal(resized, true);
  stopSize();
  assert.equal(active.size, 0);
});

test("scrolling retries a rejected instant option without masking unrelated errors", () => {
  const calls = [];
  const legacy = { scrollIntoView(options) {
    calls.push(options);
    if (options.behavior === "instant") throw new TypeError("Unknown behavior");
  } };
  scrollToBlock(legacy, "center");
  assert.deepEqual(calls, [{ block: "center", behavior: "instant" }, { block: "center", behavior: "auto" }]);
  assert.throws(() => scrollToBlock({ scrollIntoView() { throw Error("unchanged"); } }, "start"), /unchanged/);
});
