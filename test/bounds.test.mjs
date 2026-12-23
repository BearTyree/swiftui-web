import assert from "node:assert/strict";
import test from "node:test";
import { nearestSnapPoint, rubberBand } from "../dist/bounds.js";
import { Spring } from "../dist/spring.js";

const bounds = { min: -20, max: 120, limit: 60 };
const sample = (position, velocity) => rubberBand({ ...bounds, position, velocity });

test("motion inside the interval passes through, including the edges", () => {
  for (const position of [-20, 0, 110, 120]) {
    assert.deepEqual(sample(position, -370), { position, velocity: -370 });
    assert.deepEqual(sample(position), { position, velocity: 0 });
  }
});

test("overscroll approaches the same limit on either side without reversing", () => {
  for (const direction of [-1, 1]) {
    const edge = direction < 0 ? bounds.min : bounds.max;
    let previousDistance = 0, previousSpeed = 100;
    for (const d of [1, 10, 60, 120, 600, 6000, Number.MAX_VALUE]) {
      const { position, velocity } = sample(edge + direction * d, direction * 100);
      const distance = direction * (position - edge);
      assert.ok(distance > previousDistance && distance <= bounds.limit && distance < d);
      assert.ok(direction * velocity >= 0 && Math.abs(velocity) < previousSpeed);
      previousDistance = distance;
      previousSpeed = Math.abs(velocity);
    }
    assert.equal(previousDistance, bounds.limit);
  }
});

test("a single resting point supports resistance with an adjustable limit", () => {
  const drag = { position: 30, velocity: 125, min: 0, max: 0 };
  const result = rubberBand({ ...drag, limit: 40 });
  assert.equal(result.position, 24);
  assert.ok(Math.abs(result.velocity - 64) < 1e-10);
  assert.ok(rubberBand({ ...drag, limit: 80 }).position > result.position);
});

test("release speed matches the displayed derivative on entry and return", () => {
  const spring = Spring.snappy();
  const dt = 1e-6;
  for (const position of [-140, -30, -20, 120, 130, 240]) {
    for (const velocity of [-400, 400]) {
      const release = sample(position, velocity);
      const before = sample(position - velocity * dt);
      const after = sample(position + velocity * dt);
      const derivative = (after.position - before.position) / (2 * dt);
      const start = spring.sample({
        from: release.position, initialVelocity: release.velocity,
        to: nearestSnapPoint(position, [bounds.min, bounds.max], velocity), time: 0,
      });
      assert.equal(start.value, release.position);
      assert.ok(Math.abs(start.velocity - derivative) < 1e-6);
    }
  }
});

test("snap follows the projection, using motion only at a midpoint", () => {
  const points = Object.freeze([100, -20, 20, 20]);
  assert.equal(nearestSnapPoint(59, points, 500), 20);
  assert.equal(nearestSnapPoint(61, points, -500), 100);
  assert.equal(nearestSnapPoint(60, points, 1), 100);
  assert.equal(nearestSnapPoint(60, points, -1), 20);
  assert.equal(nearestSnapPoint(60, points), 20);
  assert.equal(nearestSnapPoint(20, points), 20);
  assert.equal(nearestSnapPoint(-100, points), -20);
  assert.equal(nearestSnapPoint(500, points), 100);
  assert.equal(nearestSnapPoint(10, [-5]), -5);
});

test("reject invalid bounds, coordinates, velocities and snap sets", () => {
  for (const change of [
    { limit: 0 }, { limit: -1 }, { limit: Infinity }, { min: 121 }, { max: NaN },
    { position: NaN }, { velocity: Infinity },
  ]) {
    assert.throws(() => rubberBand({ ...bounds, position: 0, ...change }), RangeError);
  }
  assert.throws(() => nearestSnapPoint(0, []), RangeError);
  assert.throws(() => nearestSnapPoint(0, [0, NaN]), RangeError);
  assert.throws(() => nearestSnapPoint(Infinity, [0]), RangeError);
  assert.throws(() => nearestSnapPoint(0, [0], -Infinity), RangeError);
});
