import assert from "node:assert/strict";
import test from "node:test";
import { glassScatter } from "../dist/scatter.js";

function image(w, h, rgba) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) out.set(rgba(i % w, Math.floor(i / w)), 4 * i);
  return out;
}

test("glass scattering preserves flat fields through all edges and on tiny rasters", () => {
  for (const [w,h,s] of [[1,1,1], [1,21,2], [25,2,1.5], [29,31,2], [6,5,3]]) {
    const scatter = glassScatter(w,h,s);
    for (const color of [[255,255,255,255], [96,171,240,152], [0,0,0,255]]) {
      const pixels = image(w,h,() => color);
      const original = pixels.slice();
      scatter(pixels);
      assert.deepEqual(pixels, original);
    }
  }
});

test("glass scattering matches a measured 2x clear capsule step along either axis", () => {
  // sRGB 64→192 measured under SwiftUI .clear at 2x, macOS 27.2.1.
  // Centerline output spans 93→215 after the flat material response.
  const expected = [94,94,95,98,102,110,124,143,165,184,198,206,211,213,214,214];
  const pixels = image(64,64,(x,y) => [x < 32 ? 93 : 215, y < 32 ? 93 : 215, 255, 255]);
  glassScatter(64,64,2)(pixels);
  for (let j = 0; j < expected.length; j++) {
    const p = (24 + j) * 65 * 4;
    assert.ok(Math.abs(pixels[p] - expected[j]) <= 3);
    assert.equal(pixels[p],pixels[p + 1]);
    assert.equal(pixels[p + 2],255);
  }
});

test("scattering ignores hidden colors, preserves coverage and can reuse the same scratch", () => {
  const scatter = glassScatter(37,9,1.5);
  for (const mask of [true,false,true]) {
    const pixels = image(37,9,(x,y) => mask && (x+y) % 4 === 0
      ? [255,0,255,0] : [8,160,213,mask ? 5 + x + y : 255]);
    const before = pixels.slice();
    scatter(pixels);
    assert.deepEqual(pixels,before);
  }
  const pixels = image(37,9,x => x < 18 ? [255,0,0,255] : [0,0,255,8]);
  scatter(pixels);
  const p = 17 * 4;
  assert.ok(pixels[p] > 240 && pixels[p] < 255);
  assert.equal(pixels[p + 1],0);
  assert.equal(pixels[p + 2],255 - pixels[p]);
  assert.equal(pixels[p + 3],255);
});

test("scattering rejects invalid dimensions and buffer lengths", () => {
  for (const args of [[0,1,1], [1,1,0], [1,NaN,1], [1,1,Infinity], [1,1.3,1]]) {
    assert.throws(() => glassScatter(...args), RangeError);
  }
  assert.throws(() => glassScatter(5,4,2)(new Uint8ClampedArray(16)),RangeError);
});

test("dark controls soften fine detail without flattening wider features across raster scales", () => {
  // Two sinusoids with identical contrast but different frequencies and axes.
  // A 3 pt Gaussian transmits about 6% at 8 pt and 73% at 24 pt.
  for (const scale of [1, 1.25, 1.5, 2, 3]) {
    const w = 128 * scale, h = 48 * scale;
    const wave = (x, period) => 128 + 96 * Math.sin(2*Math.PI * (x + .5) / (period * scale));
    const pixels = image(w, h, (x,y) => [wave(x, 8), wave(y, 24), 42, 255]);
    glassScatter(w, h, scale, true)(pixels);
    function range(n, sample) {
      const values = Array.from({length: n}, (_, i) => sample(i));
      return Math.max(...values) - Math.min(...values);
    }
    // Ignore repeated samples at the boundaries.
    const fine = range(96 * scale, x => pixels[4 * ((h/2)*w + x + 16*scale)]);
    const broad = range(24 * scale, y => pixels[4 * ((y + 12*scale)*w + w/2) + 1]);
    assert.ok(fine >= 10 && fine <= 14, "fine detail at " + scale);
    assert.ok(broad >= 137 && broad <= 145, "broad feature at " + scale);
  }
});
