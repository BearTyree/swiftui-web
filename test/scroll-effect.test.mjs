import assert from "node:assert/strict";
import test from "node:test";
import { attachScrollEffect } from "../dist/scroll-effect.js";

function fixture({ root = false } = {}) {
  let time = 200, next = 0, resize;
  const frames = new Map();
  const view = Object.assign(new EventTarget(), {
    performance: { now: () => time },
    requestAnimationFrame(fn) { frames.set(next, fn); return next++; },
    cancelAnimationFrame(id) { frames.delete(id); },
    ResizeObserver: class {
      constructor(fn) { resize = fn; }
      observe(target) { assert.equal(target, el); }
      disconnect() { resize = undefined; }
    },
  });
  const doc = Object.assign(new EventTarget(), { defaultView: view });
  const el = Object.assign(new EventTarget(), {
    ownerDocument: doc, scrollTop: 0, scrollHeight: 1000, clientHeight: 500,
  });
  if (root) doc.scrollingElement = el;
  return {
    el, view, frames, resize: () => resize?.(),
    scroll(top) {
      el.scrollTop = top;
      (root ? doc : el).dispatchEvent(new Event("scroll"));
    },
    tick(dt) {
      time += dt;
      for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(time);
    },
  };
}

test("coalesces updates, computes signed velocity and settles without scrollend", () => {
  const { el, frames, scroll, tick, view } = fixture();
  const samples = [];
  const binding = attachScrollEffect(el, v => samples.push(v));
  assert.deepEqual(samples, [{ offset: 0, progress: 0, overscroll: 0, velocity: 0 }]);
  scroll(1);
  view.dispatchEvent(new Event("resize"));
  scroll(60);
  assert.equal(samples.length, 1);
  assert.equal(frames.size, 1);
  tick(20);
  assert.deepEqual(samples.at(-1), { offset: 60, progress: 0.5, overscroll: 0, velocity: 3000 });
  scroll(45);
  tick(10);
  assert.deepEqual(samples.at(-1), { offset: 45, progress: 0.375, overscroll: 0, velocity: -1500 });
  tick(16);
  assert.equal(samples.at(-1).velocity, 0);
  assert.equal(frames.size, 0);
  scroll(45);
  tick(10);
  assert.equal(samples.length, 4);
  scroll(360);
  tick(750);
  assert.equal(samples.at(-1).velocity, 0);
  assert.equal(frames.size, 0);
  binding.dispose();
});

test("root scrollers, reversed ranges, top and bottom elasticity, and size changes", () => {
  const { el, frames, scroll, tick, resize } = fixture({ root: true });
  const samples = [];
  el.scrollTop = 75;
  const binding = attachScrollEffect(el, v => samples.push(v), { start: 100, end: 50 });
  assert.equal(samples[0].progress, 0.5);
  scroll(-5.5);
  tick(20);
  assert.equal(samples.at(-1).progress, 1);
  assert.equal(samples.at(-1).overscroll, -5.5);
  scroll(510.5);
  tick(0);
  assert.deepEqual(samples.at(-1), { offset: 510.5, progress: 0, overscroll: 10.5, velocity: 0 });
  el.clientHeight = 450;
  resize();
  tick(15);
  assert.equal(samples.at(-1).overscroll, 0);
  el.scrollHeight = 30;
  el.scrollTop = 1;
  binding.refresh();
  assert.equal(samples.at(-1).overscroll, 1);
  assert.equal(frames.size, 0);
  binding.dispose();
});

test("dispose cancels queued and reentrant frames; initial errors release listeners", () => {
  const { el, view, scroll, frames, resize, tick } = fixture();
  const samples = [];
  const binding = attachScrollEffect(el, v => samples.push(v));
  scroll(20);
  const stale = frames.get(0);
  binding.dispose();
  binding.dispose();
  stale(220);
  scroll(22);
  view.dispatchEvent(new Event("resize"));
  resize();
  binding.refresh();
  assert.equal(frames.size, 0);
  assert.equal(samples.length, 1);
  assert.throws(() => attachScrollEffect(el, () => { throw new Error("test failure"); }), /test failure/);
  scroll(24);
  assert.equal(frames.size, 0);
  const other = attachScrollEffect(el, v => { if (v.offset === 60) other.dispose(); });
  scroll(60);
  tick(20);
  assert.equal(frames.size, 0);
});

test("validates ranges and supports manual measurement in a detached document", () => {
  const { el } = fixture();
  for (const options of [{ start: NaN }, { end: Infinity }, { start: 12, end: 12 }]) {
    assert.throws(() => attachScrollEffect(el, () => {}, options), RangeError);
  }
  el.ownerDocument.defaultView = null;
  const samples = [];
  const binding = attachScrollEffect(el, v => samples.push(v));
  el.scrollTop = 130;
  binding.refresh();
  assert.equal(samples.at(-1).progress, 1);
  binding.dispose();
});
