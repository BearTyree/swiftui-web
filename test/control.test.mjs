import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { darkControlChannel, finishClearGlass } from "../dist/material.js";
import { glassField } from "../dist/optics.js";

// Mean sRGB values from three registered 2× Control Center captures. Each
// background is the matching region of Vista with its photo scrim and the
// controls hidden. These are calibration points, not a pixel-perfect oracle
// for blurred texture. No screenshot, text or account data is in the fixture.
const patches = JSON.parse(readFileSync(new URL("./fixtures/control-center.json", import.meta.url)));
const luma = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;
const linear = x => x <= 10 ? x / 3294.6 : ((x / 255 + .055) / 1.055) ** 2.4;
const whiteContrast = color => 1.05 / (.05 + luma(color.map(linear)));

for (const scene of ["cloud", "lake", "sky"]) {
  test("control transmission and foreground contrast on " + scene, t => {
    const samples = patches.filter(p => p.scene === scene);
    assert.equal(samples.length, 20);
    const baseErrors = [], finalErrors = [];
    for (const { region, backdrop, glass } of samples) {
      const base = backdrop.map(c => darkControlChannel(c, luma(backdrop)));
      const pixels = new Uint8ClampedArray([...backdrop, 255]);
      finishClearGlass(pixels, new Float32Array(1), "white");
      const final = Array.from(pixels.subarray(0, 3));
      assert.ok(whiteContrast(final) >= 4.5, region + " has low contrast");
      for (let i = 0; i < 3; i++) {
        baseErrors.push(Math.abs(base[i] - glass[i]));
        finalErrors.push(Math.abs(final[i] - glass[i]));
      }
      // Over lighter controls the native reference itself can have less
      // than 4.5:1 contrast. The final view deliberately limits those peaks.
      if (whiteContrast(glass) >= 4.5)
        assert.ok(Math.abs(luma(final) - luma(glass)) < 8, region + " drifted: " + final);
    }
    const mean = a => a.reduce((sum, v) => sum + v, 0) / a.length;
    t.diagnostic("Mean absolute sRGB error before / after contrast " +
      [mean(baseErrors), mean(finalErrors)].map(n => n.toFixed(2)).join(" / "));
    assert.ok(Math.max(...baseErrors) < 8 && mean(baseErrors) < 2.5);
    assert.ok(mean(finalErrors) < ({cloud: 13, lake: 3, sky: 7})[scene]);
  });
}

test("white controls preserve gray order and contrast through a 33³ color grid", t => {
  const steps = Array.from({ length: 33 }, (_, i) => Math.round(i * 255 / 32));
  const colors = new Uint8ClampedArray(4 * (steps.length ** 3 + 256));
  let p = 0;
  for (let i = 0; i < 256; i++, p += 4) colors.set([i, i, i, 255], p);
  for (const r of steps) for (const g of steps) for (const b of steps) {
    colors.set([r, g, b, 255], p);
    p += 4;
  }
  finishClearGlass(colors, new Float32Array(p / 4), "white");
  let worst = Infinity;
  for (let i = 0; i < p; i += 4) {
    const [r, g, b, a] = colors.subarray(i, i + 4);
    worst = Math.min(worst, whiteContrast([r, g, b]));
    assert.equal(a, 255);
    if (i < 1024) {
      assert.ok(r === g && g === b);
      if (i) assert.ok(r >= colors[i-4] && r - colors[i-4] <= 1, "gray ramp discontinuity");
    }
  }
  t.diagnostic("Lowest white contrast " + worst.toFixed(2));
  assert.ok(worst >= 4.5);
});

test("glints stay sharp and directional on circles, capsules and rounded bars", () => {
  for (const [w, h, radius] of [[44,44,22], [50,50,25], [368,54,27], [290,64,22]]) {
    for (const scale of [1, 1.25, 1.5, 2, 3]) {
      const {width, height, reflections} = glassField(w,h,radius,scale,{},true);
      const center = width >> 1;
      const row = y => reflections[y * width + center];
      assert.ok(row(0) > .68 && row(0) > row(height - 1));
      assert.ok(row(height - 1) > .6);
      assert.ok(row(Math.ceil(scale * 6)) < .02, "wide halo");
      assert.equal(row(height >> 1), 0);
      assert.ok(reflections[(height >> 1) * width] < .02, "bright lateral stroke");
      for (let y = 1; y < height / 2; y++) assert.ok(row(y) <= row(y - 1));
    }
  }
});
