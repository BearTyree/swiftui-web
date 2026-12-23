import assert from "node:assert/strict";
import test from "node:test";
import { DragGesture } from "../dist/gesture.js";

const sample = (time, x, y = 0) => ({ time, x, y });
const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected}`);

test("drag measures the full displacement from contact and stays recognized on return", () => {
  const drag = new DragGesture();
  assert.equal(drag.phase, "idle");
  assert.equal(drag.begin(sample(0, 50, 100)), null);
  assert.equal(drag.move(sample(0.01, 55, 107)), null);
  assert.equal(drag.phase, "possible");
  assert.equal(drag.value, null);
  const value = drag.move(sample(0.02, 56, 108));
  assert.equal(drag.phase, "dragging");
  assert.deepEqual(value.startLocation, { x: 50, y: 100 });
  assert.deepEqual(value.location, { x: 56, y: 108 });
  assert.deepEqual(value.translation, { x: 6, y: 8 });
  const result = drag.end(sample(0.03, 50, 100));
  assert.equal(result.kind, "ended");
  assert.deepEqual(result.value.translation, { x: 0, y: 0 });
  assert.equal(drag.phase, "idle");
  assert.equal(drag.value, null);
});

test("release can complete a tap or cross the threshold without a move event", () => {
  const drag = new DragGesture();
  drag.begin(sample(0, 5));
  const tap = drag.end(sample(0.05, 8));
  assert.equal(tap.kind, "tap");
  assert.equal(tap.value.time, 0.05);
  assert.deepEqual(tap.value.translation, { x: 3, y: 0 });
  drag.begin(sample(1, 5));
  const release = drag.end(sample(1.05, -5));
  assert.equal(release.kind, "ended");
  near(release.value.velocity.x, -200);
});

test("zero minimum distance recognizes immediately unless direction is required", () => {
  const drag = new DragGesture({ minimumDistance: 0 });
  assert.deepEqual(drag.begin(sample(0, 3, 4)).velocity, { x: 0, y: 0 });
  assert.equal(drag.end().kind, "ended");
  const vertical = new DragGesture({ minimumDistance: 0, axis: "vertical" });
  assert.equal(vertical.begin(sample(0, 0)), null);
  assert.equal(vertical.end(sample(0.01, 2, 1)).kind, "cancelled");
});

test("axis intent locks at recognition, retaining both coordinates", () => {
  const drag = new DragGesture({ axis: "horizontal" });
  drag.begin(sample(0, 0));
  assert.equal(drag.move(sample(0.01, 1, 8)), null);
  assert.deepEqual(drag.move(sample(0.02, 12, 8)).translation, { x: 12, y: 8 });
  assert.equal(drag.end(sample(0.03, 12, 40)).kind, "ended");
  drag.begin(sample(1, 0));
  assert.equal(drag.move(sample(1.01, 2, 12)), null);
  assert.equal(drag.phase, "cancelled");
  assert.equal(drag.move(sample(1.02, 50, 12)), null);
  assert.deepEqual(drag.end(), { kind: "cancelled", value: null });
});

test("lost contact, extra events and new drags leave no residual movement", () => {
  const drag = new DragGesture();
  drag.begin(sample(0, 0));
  const value = drag.move(sample(0.01, 30));
  assert.deepEqual(drag.cancel(), { kind: "cancelled", value });
  assert.equal(drag.move(sample(0.02, 40)), null);
  assert.deepEqual(drag.end(), { kind: "cancelled", value: null });
  drag.begin(sample(0.03, 80));
  drag.begin(sample(0.04, 90));
  const result = drag.end();
  assert.equal(result.kind, "tap");
  assert.deepEqual(result.value.velocity, { x: 0, y: 0 });
  assert.deepEqual(result.value.startLocation, { x: 90, y: 0 });
});

test("irregularly timed motion projects from location and translation in seconds", () => {
  const drag = new DragGesture({ projectionTime: 0.15 });
  const origin = 5_000;
  drag.begin(sample(origin, 30, 70));
  for (const dt of [0.002, 0.02, 0.023, 0.041, 0.06, 0.09, 0.12]) {
    drag.move(sample(origin + dt, 30 - 200 * dt, 70 + 400 * dt));
  }
  const { velocity, predictedEndLocation, predictedEndTranslation } = drag.end().value;
  near(velocity.x, -200);
  near(velocity.y, 400);
  near(predictedEndLocation.x, -24);
  near(predictedEndLocation.y, 178);
  near(predictedEndTranslation.x, -54);
  near(predictedEndTranslation.y, 108);
});

test("stale samples are ignored and equal timestamps replace one velocity observation", () => {
  const drag = new DragGesture({ projectionTime: 0 });
  const point = sample(0, 0);
  drag.begin(point);
  point.x = 16;
  const first = drag.move(point);
  assert.deepEqual(first.translation, { x: 16, y: 0 });
  assert.deepEqual(first.velocity, { x: 0, y: 0 });
  drag.move(sample(0.01, 60));
  const next = drag.move(sample(0.01, 20));
  near(next.velocity.x, 400);
  assert.deepEqual(next.predictedEndTranslation, next.translation);
  assert.equal(drag.move(sample(0.005, 900)), null);
  assert.equal(drag.value, next);
  assert.equal(drag.end(sample(0.002, 1000)).value, next);
});

test("recent reversal changes projection and holding before release loses momentum", () => {
  const drag = new DragGesture();
  drag.begin(sample(0, 0));
  for (const [i, x] of [10, 20, 30, 20, 10, 0, -10].entries()) {
    drag.move(sample((i + 1) / 100, x));
  }
  assert.ok(drag.value.velocity.x < 0);
  assert.ok(drag.value.predictedEndTranslation.x < -10);
  const { value } = drag.end(sample(0.22, -10));
  assert.deepEqual(value.velocity, { x: 0, y: 0 });
  assert.deepEqual(value.predictedEndLocation, value.location);
});

test("a repeated release coordinate preserves a flick for one frame but decays on a hold", () => {
  for (const delay of [1 / 120, 1 / 60, 0.2]) {
    const drag = new DragGesture();
    drag.begin(sample(0, 0));
    for (let i = 1; i <= 4; i++) drag.move(sample(i * 0.016, 20 * i));
    const up = 0.064 + delay;
    const { value } = drag.end(sample(up, 80));
    assert.equal(value.time, up);
    near(value.velocity.x, delay < 0.02 ? 1250 : 0);
    near(value.predictedEndLocation.x, delay < 0.02 ? 330 : 80);
  }
});

test("a jittery final sample has limited influence on the release velocity", () => {
  const drag = new DragGesture();
  drag.begin(sample(0, 0));
  for (let ms = 4; ms <= 80; ms += 4) drag.move(sample(ms / 1000, ms));
  near(drag.end(sample(0.081, 79)).value.velocity.x, 1_000, 50);
});

test("invalid configuration and nonfinite samples fail without corrupting a drag", () => {
  for (const option of [{ minimumDistance: -1 }, { projectionTime: Infinity }, { axis: "x" }]) {
    assert.throws(() => new DragGesture(option), RangeError);
  }
  const drag = new DragGesture();
  drag.begin(sample(0, 5));
  assert.throws(() => drag.move(sample(NaN, 15)), RangeError);
  assert.throws(() => drag.begin(sample(0.01, NaN)), RangeError);
  assert.deepEqual(drag.end(sample(0.02, 15)).value.translation, { x: 10, y: 0 });
});
