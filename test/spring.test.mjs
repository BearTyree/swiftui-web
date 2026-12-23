import assert from "node:assert/strict";
import test from "node:test";
import { Spring } from "../dist/spring.js";

const motion = { from: -3, to: 1, initialVelocity: -8 };
// Critical damping is 2√(mk) = 16.
const springs = [0, 5, 16, 32].map(damping => new Spring({ mass: 2, stiffness: 32, damping }));

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)),
    `Expected ${expected}, got ${actual}`);
}

test("energy is conserved without damping and falls to the settling threshold with damping", () => {
  for (const spring of springs) {
    const { mass, stiffness, damping } = spring;
    function energy(time) {
      const { value, velocity, acceleration } = spring.sample({ ...motion, time });
      const x = value - motion.to;
      close(mass * acceleration, -stiffness * x - damping * velocity);
      return (stiffness * x ** 2 + mass * velocity ** 2) / 2;
    }
    let previous = energy(0);
    for (let i = 1; i <= 128; i++) {
      const current = energy(i / 32);
      if (damping === 0) close(current, previous);
      else assert.ok(current < previous);
      previous = current;
    }
    const epsilon = 0.05;
    const end = spring.settlingDuration({ ...motion, epsilon });
    if (damping === 0) {
      assert.equal(end, Infinity);
    } else {
      const threshold = stiffness * epsilon ** 2 / 2;
      assert.ok(energy(end * 0.999999) > threshold);
      close(energy(end), threshold);
    }
    assert.equal(spring.settlingDuration({ from: 0, to: epsilon, epsilon }), 0);
  }
});

test("resuming a spring reproduces its trajectory and retargeting preserves velocity", () => {
  for (const spring of springs) {
    const state = spring.sample({ ...motion, time: 0.125 });
    const resume = { from: state.value, initialVelocity: state.velocity };
    const continued = spring.sample({ ...resume, to: motion.to, time: 0.25 });
    const direct = spring.sample({ ...motion, time: 0.375 });
    for (const key of ["value", "velocity", "acceleration"]) close(continued[key], direct[key]);

    const to = -7;
    const turned = spring.sample({ ...resume, to, time: 0 });
    assert.equal(turned.value, state.value);
    assert.equal(turned.velocity, state.velocity);
    close(turned.acceleration - state.acceleration, (to - motion.to) * spring.stiffness / spring.mass);
  }
});

test("scaling all physical coefficients together leaves the motion unchanged", () => {
  for (const spring of springs) {
    const scaled = new Spring({ mass: 6, stiffness: 96, damping: 3 * spring.damping });
    close(scaled.duration, spring.duration);
    close(scaled.bounce, spring.bounce);
    for (const time of [0, 0.05, 0.5, 2]) {
      const input = { ...motion, time };
      const sample = spring.sample(input);
      close(scaled.value(input), sample.value);
      close(scaled.velocity(input), sample.velocity);
      close(scaled.sample(input).acceleration, sample.acceleration);
    }
  }
});

test("both sides of critical damping approach x(t) = (1 + 3t) exp(-t)", () => {
  for (const damping of [2 - Number.EPSILON, 2, 2 + 2 * Number.EPSILON]) {
    const spring = new Spring({ stiffness: 1, damping });
    const sample = spring.sample({ from: 1, to: 0, initialVelocity: 2, time: 1 });
    close(sample.value, 4 / Math.E);
    close(sample.velocity, -1 / Math.E);
    close(sample.acceleration, -2 / Math.E);
  }
});

test("high damping resolves both the slow relaxation and the fast velocity decay", () => {
  const damping = 1e17;
  const spring = new Spring({ stiffness: 1, damping });
  // At this scale the two decay rates are 1/damping and damping to double precision.
  const sample = spring.sample({ from: 1, to: 0, time: damping });
  close(sample.value, 1 / Math.E);
  close(sample.velocity * damping, -1 / Math.E);
  close(sample.acceleration * damping ** 2, 1 / Math.E);
  const end = spring.settlingDuration({ from: 0, to: 0, initialVelocity: 1, epsilon: 0.5 });
  close(end * damping, Math.LN2);
});

test("invalid parameters and nonfinite motion are rejected", () => {
  for (const options of [
    { duration: 0 }, { duration: Infinity }, { bounce: -1 }, { bounce: 1.01 }, { bounce: NaN },
    { mass: 0, stiffness: 1, damping: 0 }, { stiffness: 0, damping: 1 }, { stiffness: 1, damping: -1 },
  ]) assert.throws(() => new Spring(options), RangeError);
  assert.throws(() => new Spring({ damping: 1 }), TypeError);
  assert.throws(() => new Spring({ duration: 1, stiffness: 1, damping: 0 }), TypeError);
  const spring = new Spring();
  for (const invalid of [{ from: NaN }, { to: -Infinity }, { initialVelocity: Infinity }, { time: NaN }]) {
    assert.throws(() => spring.sample({ ...motion, time: 0, ...invalid }), RangeError);
  }
  for (const epsilon of [0, -1, NaN, Infinity]) {
    assert.throws(() => spring.settlingDuration({ ...motion, epsilon }), RangeError);
  }
});
