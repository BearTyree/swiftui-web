import assert from "node:assert/strict";
import test from "node:test";
import { glassField } from "../dist/core.js";
import { getFixture } from "../tools/compare-native.mjs";

const { scale, width, traces } = getFixture("glass.json", "GlassReference.swift");
test("clear glass matches SwiftUI centerline displacement including a held-out 50 pt capsule", t => {
  assert.deepEqual(traces.map(trace => trace.height), [44, 48, 50, 54, 64]);
  for (const {height, samples} of traces) {
    const field = glassField(width, height, height/2, scale);
    assert.equal(samples.length, 64);
    const errors = samples.map(([distance, expected]) => {
      const x = Math.floor(distance * scale), y = Math.floor(field.height / 2);
      const delta = field.offsets[(field.width * y + x) * 2] / scale;
      return Math.abs(delta - expected);
    });
    const peak = Math.max(...errors);
    const rms = Math.sqrt(errors.reduce((s,v) => s + v*v, 0) / samples.length);
    t.diagnostic(height + " pt, peak " + peak.toFixed(3) + " pt, RMS " + rms.toFixed(3) + " pt");
    assert.ok(peak < 0.35 && rms < 0.12);
  }
});
