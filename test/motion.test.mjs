import assert from "node:assert/strict";
import test from "node:test";
import { attachMotion, Spring } from "../dist/index.js";

function surface() {
  const properties = new Map();
  return {
    ownerDocument: { defaultView: null },
    style: {
      getPropertyValue: name => properties.get(name)?.value ?? "",
      getPropertyPriority: name => properties.get(name)?.priority ?? "",
      setProperty: (name, value, priority = "") => properties.set(name, { value, priority }),
    },
    animate(_, { duration }) {
      this.effect = { currentTime: null, duration, cancel() { this.cancelled = true; } };
      return this.effect;
    },
  };
}

test("retargeting pending playback honors explicit zero velocity and ignores stale events", async () => {
  const el = surface();
  const motion = attachMotion(el, { property: "rotate", initialValue: 5 });
  const first = motion.animate(90, { initialVelocity: -30 });
  const { onfinish, oncancel } = el.effect;
  assert.equal(motion.sample().velocity, -30);
  const next = motion.animate(180, { initialVelocity: 0 });
  assert.equal(await first, "interrupted");
  onfinish();
  oncancel();
  assert.equal(motion.sample().value, 5);
  assert.equal(motion.sample().velocity, 0);
  el.effect.onfinish();
  assert.equal(await next, "finished");
  assert.equal(el.style.getPropertyValue("rotate"), "180deg");
  motion.dispose();
});

test("failed edits preserve the current effect and stop freezes its timeline position", async () => {
  const el = surface();
  const spring = Spring.bouncy();
  const motion = attachMotion(el, { property: "translateY", initialValue: 0, spring });
  const result = motion.animate(100);
  const effect = el.effect;
  effect.currentTime = 125;
  assert.throws(() => motion.set(0, NaN), RangeError);
  assert.throws(() => motion.animate(50, { spring: new Spring({ bounce: 1 }) }), RangeError);
  el.animate = () => { throw new Error("playback failed"); };
  assert.throws(() => motion.animate(50), /playback failed/);
  const value = spring.value({ from: 0, to: 100, time: 0.125 });
  assert.ok(motion.isAnimating);
  motion.stop();
  assert.equal(await result, "interrupted");
  assert.ok(effect.cancelled);
  assert.deepEqual(motion.sample(), { value, velocity: 0, acceleration: 0 });
  assert.equal(el.style.getPropertyValue("translate"), `0px ${value}px`);
  motion.dispose();
});

test("the exact playback endpoint is at rest even before the finish event", async () => {
  const el = surface();
  const motion = attachMotion(el, { property: "scale", initialValue: 0 });
  const result = motion.animate(1.04); // Duration can round down when converted back to seconds.
  el.effect.currentTime = el.effect.duration;
  assert.deepEqual(motion.sample(), { value: 1.04, velocity: 0, acceleration: 0 });
  el.effect.onfinish();
  assert.equal(await result, "finished");
  motion.dispose();
});

test("switching the preferred spring affects only new trajectories", async () => {
  const el = surface();
  const first = Spring.smooth();
  const motion = attachMotion(el, { property: "translateX", initialValue: 0, spring: first });
  const opening = motion.animate(100);
  el.effect.currentTime = 100;
  motion.spring = Spring.bouncy();
  const start = motion.sample();
  assert.deepEqual(start, first.sample({ time: 0.1, from: 0, to: 100 }));
  const closing = motion.animate(0);
  assert.equal(await opening, "interrupted");
  el.effect.currentTime = 50;
  assert.deepEqual(motion.sample(), motion.spring.sample({
    time: 0.05, from: start.value, to: 0, initialVelocity: start.velocity,
  }));
  motion.dispose();
  assert.equal(await closing, "disposed");
});

test("external cancellation reveals the destination and leaves the binding reusable", async () => {
  const el = surface();
  const motion = attachMotion(el, { property: "opacity", initialValue: 0.25 });
  const result = motion.animate(1, { initialVelocity: 2 });
  el.effect.currentTime = 125;
  assert.ok(motion.sample().value > 0.25);
  el.effect.currentTime = null;
  el.effect.oncancel();
  assert.equal(await result, "interrupted");
  assert.equal(el.effect.oncancel, null);
  assert.equal(el.effect.onfinish, null);
  assert.equal(motion.isAnimating, false);
  assert.deepEqual(motion.sample(), { value: 1, velocity: 0, acceleration: 0 });
  assert.equal(el.style.getPropertyValue("opacity"), "1");
  const next = motion.animate(0);
  motion.set(0.5);
  assert.equal(await next, "interrupted");
  assert.equal(el.style.getPropertyValue("opacity"), "0.5");
  motion.dispose();
});

test("disposal releases both translation axes and restores the original inline priority once", async () => {
  const el = surface();
  el.style.setProperty("translate", "10% 8px", "important");
  const x = attachMotion(el, { property: "translateX", initialValue: 0 });
  const bindY = () => attachMotion(el, { property: "translateY", initialValue: 3 });
  assert.throws(bindY, /translate/);
  const result = x.animate(100);
  el.effect.currentTime = 100;
  const last = x.sample();
  assert.ok(last.value > 0 && last.velocity > 0);
  x.dispose();
  assert.equal(await result, "disposed");
  assert.deepEqual(x.sample(), { value: last.value, velocity: 0, acceleration: 0 });
  assert.equal(el.style.getPropertyValue("translate"), "10% 8px");
  assert.equal(el.style.getPropertyPriority("translate"), "important");
  const y = bindY();
  x.dispose();
  x.set(12);
  assert.equal(await x.animate(24), "disposed");
  assert.equal(el.style.getPropertyValue("translate"), "0px 3px");
  y.dispose();
});

test("settled targets and missing Web Animations finish immediately", async () => {
  const el = surface();
  const motion = attachMotion(el, { property: "opacity", initialValue: 0.5 });
  assert.equal(await motion.animate(0.5001), "finished");
  assert.equal(motion.sample().value, 0.5001);
  assert.equal(el.effect, undefined);
  delete el.animate;
  assert.equal(await motion.animate(1, { initialVelocity: -5 }), "finished");
  assert.deepEqual(motion.sample(), { value: 1, velocity: 0, acceleration: 0 });
  motion.dispose();
});
