import assert from "node:assert/strict";
import test from "node:test";
import { finishClearGlass } from "../dist/material.js";
import { glassField } from "../dist/optics.js";
import { getFixture } from "../tools/compare-native.mjs";

const { width, height, scale, distance, traces } =
  getFixture("glass-material.json", "GlassMaterialReference.swift");
const field = glassField(width, height, height / 2, scale);
const luma = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;

// On a uniform background every refracted ray and blur tap has the same
// source color. Only the material response and edge lighting can vary.
const lights = Float32Array.from({ length: field.height }, (_, y) =>
  field.highlights[y * field.width + Math.floor(field.width / 2)]);

for (const scheme of ["light", "dark"]) {
  test(`SwiftUI clear glass in ${scheme} appearance matches center colors and both rim profiles`, t => {
    const samples = traces.filter(trace => trace.scheme === scheme);
    assert.equal(samples.length, 14);
    assert.equal(distance.length, 34);
    let centerPeak = 0, edgePeak = 0, interiorPeak = 0;
    for (const trace of samples) {
      const { source, center } = trace;
      const data = new Uint8ClampedArray(field.height * 4);
      for (let p = 0; p < data.length; p += 4) data.set([...source, 255], p);
      finishClearGlass(data, lights);
      const row = y => data.subarray(4 * y, 4 * y + 3);
      const actual = row(Math.floor(field.height / 2));
      const error = Math.max(...center.map((v, c) => Math.abs(actual[c] - v)));
      centerPeak = Math.max(centerPeak, error);
      assert.ok(error <= 2, `${source} center measured ${actual}, expected ${center}`);

      for (const side of ["top", "bottom"]) {
        assert.equal(trace[side].length, distance.length);
        for (const [i, d] of distance.entries()) {
          // Negative distances lie outside the canvas on the bare source.
          const offset = Math.floor(d * scale);
          const y = side === "top" ? offset : field.height - 1 - offset;
          const value = luma(d < 0 ? source : row(y));
          const delta = Math.abs(value - trace[side][i]);
          const edge = d >= 0 && d < 1;
          if (edge) edgePeak = Math.max(edgePeak, delta);
          else if (d > 0) interiorPeak = Math.max(interiorPeak, delta);
          assert.ok(delta <= (edge ? 5 : 2),
            `${source} ${side} at ${d} pt measured ${value.toFixed(2)}, expected ${trace[side][i]}`);
        }
      }
    }
    t.diagnostic(`Peak errors on 0–255 scale, center RGB ${centerPeak}, interior luma ${interiorPeak.toFixed(2)}, rim luma ${edgePeak.toFixed(2)}`);
  });
}
