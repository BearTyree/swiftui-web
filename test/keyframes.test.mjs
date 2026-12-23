import assert from "node:assert/strict";
import test from "node:test";
import { springKeyframes } from "../dist/keyframes.js";
import { Spring } from "../dist/spring.js";

// Reconstruct the linearly interpolated motion, including the final snap.
function checkCurve(spring, motion) {
  const { duration, frames } = springKeyframes(spring, motion);
  assert.equal(duration, spring.settlingDuration(motion));
  assert.ok(Number.isFinite(duration) && duration > 0);
  assert.deepEqual(frames[0], { offset: 0, value: motion.from });
  assert.deepEqual(frames.at(-1), { offset: 1, value: motion.to });
  let error = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    assert.ok(a.offset < b.offset && Number.isFinite(b.value));
    for (let n = 1; n <= 16; n++) {
      const u = n / 16;
      const time = duration * (a.offset + u * (b.offset - a.offset));
      const value = a.value + u * (b.value - a.value);
      error = Math.max(error, Math.abs(value - spring.sample({ ...motion, time }).value));
    }
  }
  const epsilon = motion.epsilon ?? 0.001;
  assert.ok(error <= epsilon + 1e-10, `Maximum error ${error} exceeds ${epsilon}`);
  return frames;
}

test("normalized keyframes follow the spring and preserve overshoot", () => {
  const frames = checkCurve(Spring.bouncy(), { from: 0, to: 1 });
  assert.ok(frames.some(frame => frame.value > 1));
  assert.ok(frames.length < 100);
});

test("absolute error stays bounded on large excursions across damping regimes", () => {
  for (const bounce of [-0.95, 0, 0.6]) {
    checkCurve(new Spring({ duration: 0.3, bounce }), {
      from: 1200, to: -800, initialVelocity: 18000, epsilon: 0.05,
    });
  }
});

test("a fast 400 px swipe stays within the error budget through the last snap", () => {
  const spring = Spring.bouncy({ duration: 0.35 });
  const motion = { from: 0, to: 400, initialVelocity: 2500 };
  const precise = checkCurve(spring, motion);
  const pixels = checkCurve(spring, { ...motion, epsilon: 0.05 });
  assert.ok(pixels.length < precise.length);
  const end = spring.settlingDuration(motion);
  for (let i = 0; i <= 120; i++) {
    assert.ok(Math.abs(spring.value({ ...motion, time: end + i / 120 }) - 400) <= 0.001);
  }
});

test("fast oscillations do not alias even when the endpoints coincide", () => {
  const omega = 2 * Math.PI * 240;
  const spring = new Spring({ mass: 2, stiffness: 2 * omega ** 2, damping: 0.2 * omega });
  const frames = checkCurve(spring, { from: 2, to: 2, initialVelocity: -omega });
  assert.ok(frames.some(frame => frame.value < 1.1));
  assert.ok(frames.some(frame => frame.value > 2.7));
});

test("a settled spring yields two exact endpoints with zero duration", () => {
  assert.deepEqual(springKeyframes(Spring.smooth(), { from: 1, to: 1.0001 }), {
    duration: 0,
    frames: [{ offset: 0, value: 1 }, { offset: 1, value: 1.0001 }],
  });
});

test("invalid, nonsettling and impractically dense curves fail explicitly", () => {
  const motion = { from: 0, to: 1 };
  for (const invalid of [
    { from: NaN }, { to: Infinity }, { initialVelocity: -Infinity },
    { epsilon: NaN }, { epsilon: Infinity }, { epsilon: 0 }, { epsilon: -1 },
  ]) {
    assert.throws(() => springKeyframes(Spring.smooth(), { ...motion, ...invalid }), RangeError);
  }
  assert.throws(() => springKeyframes(new Spring({ bounce: 1 }), motion), RangeError);
  assert.throws(() => springKeyframes(Spring.smooth(), { ...motion, epsilon: 1e-12 }), /Too many/);
});
