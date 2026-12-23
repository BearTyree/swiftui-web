import assert from "node:assert/strict";
import { getFixture } from "../tools/compare-native.mjs";
import test from "node:test";
import { Spring } from "../dist/spring.js";

const fixture = getFixture("springs.json", "SpringReference.swift");

test("Spring matches SwiftUI.Spring trajectories and physical constants", (t) => {
  const maxError = { value: 0, velocity: 0, constants: 0 };
  let count = 0;
  let slopeChecks = 0;

  for (const { kind, options, from, to, initialVelocity, constants, samples } of fixture.cases) {
    const label = `${kind} ${JSON.stringify(options)}`;
    const spring = kind === "duration" || kind === "physical"
      ? new Spring(options)
      : Spring[kind](options);
    const overdamped = constants.bounce < 0;

    // On macOS 27.2.1, SwiftUI's overdamped stiffness getter adds the squared
    // frequency to the squared decay rate. The trajectory uses their difference.
    const { damping, mass, stiffness } = constants;
    const physicalStiffness = overdamped ? damping ** 2 / (2 * mass) - stiffness : stiffness;
    for (const [key, expected] of Object.entries({ ...constants, stiffness: physicalStiffness })) {
      const error = Math.abs(spring[key] - expected);
      assert.ok(error <= 1e-12, `${label} ${key} = ${spring[key]}, expected ${expected}`);
      maxError.constants = Math.max(maxError.constants, error);
    }

    for (const { time, value, velocity, slope } of samples) {
      const sample = spring.sample({ from, to, initialVelocity, time });
      // On the same runtime, overdamped .velocity reports the derivative plus
      // the displacement for t > 0. Check that offset against native positions
      // before using the full-precision velocity to test the physical derivative.
      const derivative = overdamped && time > 0 ? velocity - (to - from) : velocity;
      if (overdamped && time > 0) {
        assert.ok(Math.abs(derivative - slope) <= 1e-9, `${label} at ${time}s: check native velocity offset`);
        slopeChecks++;
      }
      for (const [key, expected] of Object.entries({ value, velocity: derivative })) {
        const error = Math.abs(sample[key] - expected);
        assert.ok(error <= 1e-10, `${label} at ${time}s: ${key} = ${sample[key]}, expected ${expected}`);
        maxError[key] = Math.max(maxError[key], error);
      }
      count++;
    }
  }

  assert.ok(count > 0 && slopeChecks > 0);
  t.diagnostic(`${fixture.sdk} SDK, ${fixture.runtime}, ${count} samples, ${slopeChecks} overdamped slope checks`);
  t.diagnostic(`Maximum absolute errors ${JSON.stringify(maxError)}`);
});
