import assert from "node:assert/strict";
import test from "node:test";
import { interactiveTransition } from "../dist/interactive.js";
import { Spring } from "../dist/spring.js";
import { getFixture } from "../tools/compare-native.mjs";

const reference = getFixture("interaction.json", "InteractionReference.swift");

test("interactive releases and in-flight retargets follow SwiftUI.Spring at irregular frame times", async t => {
  let now = 0, id = 0;
  const pending = new Map();
  t.mock.method(performance, "now", () => now);
  for (const [key, value] of Object.entries({
    requestAnimationFrame(callback) { pending.set(++id, callback); return id; },
    cancelAnimationFrame(handle) { pending.delete(handle); },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  function draw(time) {
    now = time;
    assert.equal(pending.size, 1);
    const [[handle, callback]] = pending;
    pending.delete(handle);
    callback(now);
  }

  const errors = { value: 0, velocity: 0, acceleration: 0 };
  let count = 0;
  for (const { from, initialVelocity, legs } of reference.releases) {
    const spring = Spring.snappy({ duration: reference.duration });
    // Observe the actual calls made by the driver, including inherited velocity.
    const probe = t.mock.method(spring, "sample");
    const motion = interactiveTransition(() => {}, { spring, accessibilityReduceMotion: false });
    motion.set(from, initialVelocity);
    let previous;
    for (const { to, frames } of legs) {
      const current = motion.animate(to);
      if (previous) assert.equal(await previous, "interrupted");
      previous = current;
      const start = now;
      for (const frame of frames) {
        draw(start + frame.time * 1000);
        const sample = probe.mock.calls.at(-1).result;
        assert.equal(motion.value, sample.value);
        for (const key of Object.keys(errors)) {
          errors[key] = Math.max(errors[key], Math.abs(sample[key] - frame[key]));
        }
        count++;
      }
    }
    draw(now + 2000);
    assert.equal(await previous, "finished");
    assert.equal(motion.value, legs.at(-1).to);
    assert.equal(pending.size, 0);
    motion.dispose();
  }
  t.diagnostic(`${reference.runtime}, ${count} frames, peak progress errors ${JSON.stringify(errors)}`);
  assert.ok(count >= 39);
  assert.ok(errors.value < 1e-11 && errors.velocity < 1e-10);
  assert.ok(errors.acceleration < 1e-7); // Finite differences of the native velocity.
});
