import assert from "node:assert/strict";
import test from "node:test";
import { interactiveTransition } from "../dist/interactive.js";
import { Spring } from "../dist/spring.js";

function clock(t) {
  let time = 1500, id = 0;
  const frames = new Map(), listeners = new Set();
  const media = {
    matches: false,
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
  };
  for (const [name, value] of Object.entries({
    performance: { now: () => time },
    requestAnimationFrame(callback) { frames.set(++id, callback); return id; },
    cancelAnimationFrame: id => frames.delete(id),
    matchMedia: () => media,
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
  }
  return {
    frames, listeners,
    tick(dt) {
      time += dt;
      for (const [id, draw] of [...frames]) if (frames.delete(id)) draw(time);
    },
    reduce(matches) {
      media.matches = matches;
      for (const listener of listeners) listener();
    },
  };
}

test("a release and its reversal preserve position and signed speed across irregular frames", async t => {
  const { frames, tick } = clock(t);
  const spring = Spring.snappy();
  const values = [];
  const p = interactiveTransition(v => values.push(v), { spring, initialValue: 0.1 });
  p.set(0.95, 6);
  assert.deepEqual(values, [0.1, 0.95]);
  assert.equal(frames.size, 0);
  const opening = p.animate(1);
  tick(17);
  tick(45);
  const release = spring.sample({ from: 0.95, to: 1, time: 0.062, initialVelocity: 6 });
  assert.ok(release.value > 1);
  assert.equal(p.value, release.value);
  const stale = [...frames.values()][0];
  const closing = p.animate(-1);
  assert.equal(await opening, "interrupted");
  stale(5000);
  assert.equal(p.value, release.value);
  assert.equal(frames.size, 1);
  tick(31);
  assert.equal(p.value, spring.value({
    from: release.value, to: -1, time: 0.031, initialVelocity: release.velocity,
  }));
  tick(5000);
  assert.equal(await closing, "finished");
  assert.equal(values.at(-1), -1);
  assert.equal(p.isAnimating, false);
  assert.equal(frames.size, 0);
  assert.equal(await p.animate(-1), "finished");
  p.dispose();
});

test("explicit zero velocity, validation, stops and disposal", async t => {
  const { frames, tick, listeners } = clock(t);
  const spring = Spring.smooth();
  const p = interactiveTransition(() => {}, { spring });
  p.set(10, 45);
  const first = p.animate(50, { initialVelocity: 0 });
  assert.throws(() => p.set(NaN), RangeError);
  assert.throws(() => p.animate(2, { initialVelocity: Infinity }), RangeError);
  tick(75);
  p.stop();
  const held = spring.value({ from: 10, to: 50, time: 0.075 });
  assert.equal(await first, "interrupted");
  assert.equal(frames.size, 0);
  assert.equal(p.value, held);
  const second = p.animate(10);
  tick(35);
  assert.equal(p.value, spring.value({ from: held, to: 10, time: 0.035 }));
  p.set(5);
  assert.equal(await second, "interrupted");
  const last = p.animate(25);
  p.dispose();
  p.dispose();
  assert.equal(await last, "disposed");
  assert.equal(await p.animate(1), "disposed");
  p.set(2);
  assert.equal(p.value, 5);
  assert.equal(listeners.size + frames.size, 0);
});

test("system motion changes finish a pending release unless overridden", async t => {
  const { frames, listeners, reduce } = clock(t);
  const p = interactiveTransition(() => {});
  const q = interactiveTransition(() => {}, { accessibilityReduceMotion: false });
  assert.equal(listeners.size, 1);
  const first = p.animate(1);
  const fixed = q.animate(1);
  reduce(true);
  assert.equal(await first, "finished");
  assert.equal(p.value, 1);
  assert.equal(await p.animate(0), "finished");
  assert.equal(p.value, 0);
  assert.equal(frames.size, 1);
  reduce(false);
  const second = p.animate(2);
  assert.equal(frames.size, 2);
  p.dispose();
  q.dispose();
  assert.deepEqual(await Promise.all([second, fixed]), ["disposed", "disposed"]);
  assert.equal(listeners.size + frames.size, 0);
});

test("a reentrant retarget or an update error cannot leave orphaned frames", async t => {
  const { frames, tick } = clock(t);
  let reversal;
  const p = interactiveTransition(value => {
    if (!value) return;
    if (reversal) throw new Error("draw failed");
    reversal = p.animate(0);
  });
  const opening = p.animate(1);
  tick(50);
  assert.equal(await opening, "interrupted");
  assert.equal(frames.size, 1);
  tick(50);
  await assert.rejects(reversal, /draw failed/);
  assert.equal(p.isAnimating, false);
  assert.equal(frames.size, 0);
  p.dispose();
});

test("without a frame clock, transitions commit synchronously", async () => {
  const p = interactiveTransition(() => {});
  const result = p.animate(4);
  assert.equal(p.value, 4);
  assert.equal(await result, "finished");
  assert.throws(() => interactiveTransition(() => {}, { spring: new Spring({ bounce: 1 }) }), RangeError);
  p.dispose();
});
