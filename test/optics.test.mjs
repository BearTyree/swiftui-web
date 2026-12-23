import assert from "node:assert/strict";
import test from "node:test";
import { glassField } from "../dist/optics.js";

function sample({ width, offsets, highlights }, x, y) {
  const i = y * width + x;
  return [offsets[2 * i], offsets[2 * i + 1], highlights[i]];
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.00001, `${actual} != ${expected}`);
}

test("rays follow Snell's law at the shoulder and leave the center untouched", () => {
  const bevel = 12, depth = 18, refractiveIndex = 1.43;
  const lens = glassField(122, 48, 24, 2, { bevel, depth, refractiveIndex });
  // Independent ray construction from numerical tangents to the surface.
  const height = d => depth / 2 * (1 + Math.sqrt(1 - (1 - d / bevel) ** 3));
  for (let y = 0; y < bevel * 2; y++) {
    const d = (y + 0.5) / 2;
    const delta = 1e-5;
    const incidence = Math.atan((height(d + delta) - height(d - delta)) / (2 * delta));
    const transmission = Math.asin(Math.sin(incidence) / refractiveIndex);
    const expected = height(d) * Math.tan(incidence - transmission);
    const [dx, dy] = sample(lens, 122, y);
    close(dx, 0);
    close(dy / 2, expected);
  }
  for (let y = bevel * 2; y < lens.height - bevel * 2; y++) {
    assert.deepEqual(sample(lens, 122, y), [0, 0, 0]);
  }
});

test("the circular rim bends toward the center with directional highlights", () => {
  const lens = glassField(65, 49, 100, 1, { cornerStyle: "circular" });
  assert.deepEqual(sample(lens, 0, 0), [0, 0, 0]);
  const [dx, dy] = sample(lens, 8, 9);
  assert.ok(dx > 0 && dy > 0);
  close(dx / dy, (24.5 - 8.5) / (24.5 - 9.5));
  for (let y = 0; y < lens.height; y++) {
    for (let x = 0; x < lens.width; x++) {
      const [a, b, light] = sample(lens, x, y);
      const [c, d] = sample(lens, lens.width - 1 - x, lens.height - 1 - y);
      close(a, -c);
      close(b, -d);
      assert.ok(Math.abs(light) <= 1);
    }
  }
  const top = sample(lens, 32, 0);
  assert.ok(top[1] > 21 && top[1] < 26);
  assert.ok(top[2] > 0);
  close(top[2], sample(lens, 32, 48)[2]);
  assert.equal(sample(lens, 32, 1)[2], 0, "no inner shadow on clear glass");
  assert.equal(sample(lens, 0, 24)[2], 0, "lateral edges have no white fill");
  const physical = glassField(65, 49, 100, 1, { profile: "physical" });
  assert.ok(physical.highlights.some(value => value < 0));
  assert.ok(sample(physical, 32, 0)[2] > sample(physical, 32, 48)[2]);
});

test("scale changes the raster, preserving the optical profile in CSS pixels", () => {
  const low = glassField(126, 48, 24, 1);
  const high = glassField(126, 48, 24, 3);
  // At 3x, every third pixel starting at 1 shares a center with a 1x pixel.
  for (let y = 0; y < low.height; y++) {
    for (let x = 0; x < low.width; x++) {
      const [dx, dy, light] = sample(low, x, y);
      const [u, v, gloss] = sample(high, 3 * x + 1, 3 * y + 1);
      close(dx, u / 3);
      close(dy, v / 3);
      close(light, gloss);
    }
  }
  const fractional = glassField(101.75, 44.25, 2, 1.5);
  assert.equal(fractional.width, 153);
  assert.equal(fractional.height, 66);
  assert.equal(fractional.offsets.length, 153 * 66 * 2);
  assert.equal(fractional.highlights.length, 153 * 66);
});

test("flat and index-matched lenses are neutral, and invalid dimensions fail early", () => {
  for (const options of [{ depth: 0 }, { bevel: 0 }, { refractiveIndex: 1 }]) {
    const lens = glassField(48, 48, 24, 1, options);
    assert.ok(lens.offsets.every(value => value === 0));
    assert.ok(lens.highlights.every(value => value === 0));
  }
  assert.equal(glassField(0, 45, 25, 2).offsets.length, 0);
  for (const args of [
    [-1, 48, 0, 1], [24, 24, NaN, 1], [10, 10, 0, 0], [48, 48, 24, 1, { bevel: Infinity }],
    [48, 48, 24, 1, { depth: -1 }], [48, 48, 24, 1, { refractiveIndex: 0.9 }],
    [48, 48, 24, 1, { depth: 1e50 }], [1e200, 1e200, 1, 1],
  ]) assert.throws(() => glassField(...args), RangeError);
});
