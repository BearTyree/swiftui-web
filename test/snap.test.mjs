import assert from "node:assert/strict";
import test from "node:test";
import { attachSnapDrag } from "../dist/index.js";

class Handle extends EventTarget {
  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture() { this.captured = undefined; }

  send(type, timeStamp, clientX = 0, clientY = 0) {
    const event = Object.assign(new Event(type), {
      pointerId: 1, isPrimary: true, button: 0, clientX, clientY,
    });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    this.dispatchEvent(event);
  }
}

function setup(value, options = {}) {
  const handle = new Handle();
  const releases = [], targets = [];
  let velocity = 0;
  const motion = {
    sample: () => ({ value, velocity, acceleration: 0 }),
    set(next, speed = 0) { value = next; velocity = speed; },
    stop() { velocity = 0; },
    animate(to, { initialVelocity = velocity } = {}) {
      releases.push({ from: value, to, initialVelocity });
      return Promise.resolve("finished");
    },
  };
  const detach = attachSnapDrag(handle, {
    motion, snapPoints: [200, 0, 100], onTarget: target => targets.push(target), ...options,
  });
  return { handle, motion, releases, targets, detach };
}

test("release projects from the displayed position using the final pointer sample", () => {
  for (const [options, target] of [[{}, 200], [{ projectionTime: 0 }, 100]]) {
    const { handle, releases, targets, detach } = setup(100, options);
    handle.send("pointerdown", 0, 30);
    handle.send("pointermove", 20, 39);
    handle.send("pointerup", 40, 48);
    assert.deepEqual(targets, [target]);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].from, 118);
    assert.equal(releases[0].to, target);
    assert.ok(Math.abs(releases[0].initialVelocity - 450) < 1e-8);
    detach();
  }
});

test("a vertical drag releases with the resistance-adjusted speed and position", () => {
  const { handle, releases, targets, detach } = setup(100, {
    axis: "vertical", limit: 40, snapPoints: [0, 100], minimumDistance: 5,
  });
  handle.send("pointerdown", 0, 20, 50);
  handle.send("pointermove", 20, 18, 65);
  handle.send("pointerup", 40, 16, 80);
  // A 30px overshoot compresses to 24px, with a speed multiplier of (24/30)^3.
  assert.deepEqual(targets, [100]);
  assert.equal(releases[0].from, 124);
  assert.ok(Math.abs(releases[0].initialVelocity - 384) < 1e-8);
  detach();
});

test("cancellation returns to the stop nearest the origin without committing a target", () => {
  for (const event of ["pointercancel", "lostpointercapture"]) {
    const { handle, releases, targets, detach } = setup(30);
    handle.send("pointerdown", 0);
    handle.send("pointermove", 40, 100);
    handle.send(event, 50);
    handle.send("pointerup", 60, 100);
    assert.deepEqual(releases, [{ from: 130, to: 0, initialVelocity: 0 }]);
    assert.deepEqual(targets, []);
    assert.equal(handle.captured, undefined);
    detach();
  }
});

test("an off-axis gesture leaves existing motion alone and detaching freezes an active drag", () => {
  const { handle, motion, releases, targets, detach } = setup(25, { minimumDistance: 8 });
  motion.set(25, 80);
  handle.send("pointerdown", 0);
  handle.send("pointermove", 10, 1, 12);
  assert.equal(motion.sample().velocity, 80);
  handle.send("pointerdown", 20);
  handle.send("pointermove", 40, 15);
  assert.ok(motion.sample().velocity > 0);
  detach();
  handle.send("pointerup", 60, 25);
  assert.equal(handle.captured, undefined);
  assert.deepEqual(motion.sample(), { value: 40, velocity: 0, acceleration: 0 });
  assert.deepEqual(releases, []);
  assert.deepEqual(targets, []);
});

test("grabbing a spring past the outer stop preserves its visible position", () => {
  const { handle, motion, detach } = setup(240);
  motion.set(240, -150);
  handle.send("pointerdown", 0, 60);
  assert.deepEqual(motion.sample(), { value: 240, velocity: 0, acceleration: 0 });
  handle.send("pointermove", 10, 55);
  assert.equal(motion.sample().value, 235);
  detach();
});

test("invalid snap points, axes, resistance and gesture settings fail on attachment", () => {
  for (const options of [
    { snapPoints: [] }, { snapPoints: [0, NaN] }, { snapPoints: [Infinity] },
    { axis: "both" }, { limit: 0 }, { limit: Infinity },
    { minimumDistance: -1 }, { projectionTime: NaN },
  ]) assert.throws(() => setup(0, options), RangeError);
});
