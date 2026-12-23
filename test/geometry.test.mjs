import assert from 'node:assert/strict';
import { getFixture } from '../tools/compare-native.mjs';
import test from 'node:test';
import { transitionClip } from '../dist/transition-clip.js';
import {
  RoundedRectangle, UnevenRoundedRectangle, roundedRectangle, unevenRoundedRectangle,
} from '../dist/geometry.js';

const fixture = getFixture('corners.json', 'CornerReference.swift');

// Inspect the serialized geometry a renderer receives. Keep the start point,
// both controls and the end point in the same format as CornerReference.swift.
function cubics({ svgPath, clipPath }) {
  assert.equal(clipPath, `path("${svgPath}")`);
  assert.match(svgPath, /^M[\d .e+MLC-]+Z$/);
  const result = [];
  let point;
  for (const [, cmd, data] of svgPath.matchAll(/([MLC])([^MLCZ]+)/g)) {
    const coords = data.split(' ').map(Number);
    assert.equal(coords.length, cmd === 'C' ? 6 : 2);
    assert.ok(coords.every(Number.isFinite));
    if (cmd === 'C') result.push([...point, ...coords]);
    point = coords.slice(-2);
  }
  return result;
}

function draw(options) {
  return options.cornerRadii ? UnevenRoundedRectangle(options) : RoundedRectangle(options);
}

test('SwiftUI mode reproduces sampled native control points and endpoints', t => {
  let count = 0, worst = 0;
  for (const { options, cubics: native } of fixture.cases) {
    const actual = cubics(draw({ ...options, curve: 'swiftUI' }));
    assert.equal(actual.length, native.length);
    for (const [i, c] of actual.entries()) {
      const error = Math.max(...c.map((v, k) => Math.abs(v - native[i][k])));
      assert.ok(error < 0.000005, `${JSON.stringify(options)} cubic ${i} error ${error}`);
      worst = Math.max(worst, error);
      count++;
    }
  }
  assert.ok(count > 0);
  t.diagnostic(`${fixture.sdk} SDK, ${fixture.runtime}, ${count} cubics, max coordinate error ${worst} pt`);
});

function sample(c, t) {
  const a = 1 - t;
  const at = i => a ** 3 * c[i] + 3 * a * a * t * c[i + 2]
    + 3 * a * t * t * c[i + 4] + t ** 3 * c[i + 6];
  return [at(0), at(1)];
}

// The G² fit moves the joins and changes parameter speed. Compare to the
// nearest point on the corresponding corner, including neighboring cubics.
function distance(c, [x, y]) {
  function squared(t) {
    const [a, b] = sample(c, t);
    return (a - x) ** 2 + (b - y) ** 2;
  }
  let lo = 0, hi = 1;
  for (let i = 0; i < 36; i++) {
    const a = (2 * lo + hi) / 3;
    const b = (lo + 2 * hi) / 3;
    if (squared(a) < squared(b)) hi = b;
    else lo = a;
  }
  return Math.sqrt(Math.min(squared(0), squared(1), squared((lo + hi) / 2)));
}

test('G² outline stays close to SwiftUI across both directions of comparison', t => {
  let worst = 0, count = 0;
  for (const { options, cubics: native } of fixture.cases) {
    if (options.style !== 'continuous') continue;
    const actual = cubics(draw(options));
    assert.equal(actual.length, native.length);
    for (const [from, to] of [[actual, native], [native, actual]]) {
      for (const [i, c] of from.entries()) {
        const start = i - i % 3;
        const corner = to.slice(start, start + 3);
        for (let j = 0; j <= 32; j++) {
          const p = sample(c, j / 32);
          const error = Math.min(...corner.map(segment => distance(segment, p)));
          assert.ok(error < 0.055, `${JSON.stringify(options)} cubic ${i} error ${error}`);
          worst = Math.max(worst, error);
          count++;
        }
      }
    }
  }
  t.diagnostic(`${count} bidirectional samples, max G² outline deviation ${worst.toFixed(6)} pt`);
});

// Signed endpoint curvature κ = cross(B′, B″) / |B′|³.
function endpoint(c, end) {
  const i = end ? 4 : 0;
  const dx = c[i + 2] - c[i], dy = c[i + 3] - c[i + 1];
  const j = end ? 2 : 0;
  const ddx = c[j + 4] - 2 * c[j + 2] + c[j];
  const ddy = c[j + 5] - 2 * c[j + 3] + c[j + 1];
  const length = Math.hypot(dx, dy);
  assert.ok(length > 0);
  return [dx / length, dy / length, 2 * (dx * ddy - dy * ddx) / (3 * length ** 3)];
}

function close(a, b) {
  for (const [i, x] of a.entries()) assert.ok(Math.abs(x - b[i]) < 1e-9, `${a} != ${b}`);
}

test('all G² joins match tangent and signed curvature even as shoulders meet', () => {
  const saturated = RoundedRectangle({ width: 46.3, height: 46.3, cornerRadius: 200 });
  assert.doesNotMatch(saturated.svgPath, /L/);
  assert.deepEqual(cubics(saturated)[0].slice(0, 2), cubics(saturated).at(-1).slice(-2));
  const edges = [[0, 1, 0], [-1, 0, 0], [0, -1, 0], [1, 0, 0]];
  function verify(options) {
    const cs = cubics(draw(options));
    assert.equal(cs.length, 12);
    for (let i = 0; i < 4; i++) {
      const [a, b, c] = cs.slice(3 * i, 3 * i + 3);
      close(endpoint(a, false), edges[i]);
      close(endpoint(a, true), endpoint(b, false));
      close(endpoint(b, true), endpoint(c, false));
      close(endpoint(c, true), edges[(i + 1) % 4]);
      const next = cs[(3 * i + 3) % 12];
      const [dx, dy] = edges[(i + 1) % 4];
      assert.ok((next[0] - c[6]) * dx + (next[1] - c[7]) * dy >= -1e-12);
    }
  }
  for (let width = 40; width <= 64; width += 2) {
    for (let height = 40; height <= 64; height += 2) verify({ width, height, cornerRadius: 20 });
  }
  for (const { options } of fixture.cases) if (options.style === 'continuous') verify(options);
});

test('zoom and matched geometry keep the same visible G² curve through nonuniform scales', () => {
  for (const [width, height, radius, sx, sy] of [
    [240, 80, 40, 1, 1], [300, 300, 14.5, .7, .2], [338, 88, 30, 1.3, .7],
    [80, 80, 40, 1, 1], [230, 140, 999, .84, 1.02], [390, 800, 0, 1, 1],
    [110, 170, { topLeading: 64, topTrailing: 18, bottomTrailing: 33, bottomLeading: 5 }, .6, 1.2],
    [250, 120, { topLeading: 0, topTrailing: 999, bottomTrailing: 17, bottomLeading: 56 }, .7, .45],
    [80, 110, { topLeading: 48, topTrailing: 3, bottomTrailing: 0, bottomLeading: 0 }, 1.5, .5],
    [390, 800, { topLeading: 0, topTrailing: 0, bottomTrailing: 0, bottomLeading: 0 }, 1, 1],
  ]) {
    const clipPath = transitionClip(width, height, radius, sx, sy);
    const svgPath = clipPath.slice(6, -2);
    const actual = cubics({ svgPath, clipPath });
    // WAAPI requires identical commands even when shoulders meet or disappear.
    assert.equal(svgPath.replace(/[^MLCZ]/g, ''), 'MCCCLCCCLCCCLCCCZ');
    const w = width * sx, h = height * sy;
    const options = typeof radius === 'number' ? { cornerRadius: radius } : { cornerRadii: radius };
    const shape = draw({ width: w, height: h, ...options });
    const resting = cubics(shape);
    // Resting paths skip square corners. Animation retains three collapsed
    // cubics at each such vertex so a rounded neighbor can move smoothly.
    const { topLeading: tl, topTrailing: tr, bottomTrailing: br, bottomLeading: bl } = shape.cornerRadii;
    for (const [i, [r, x, y]] of [[br,w,h], [bl,0,h], [tl,0,0], [tr,w,0]].entries()) {
      if (r === 0) resting.splice(3 * i, 0, ...Array(3).fill([x,y,x,y,x,y,x,y]));
    }
    // Transition paths start at the top left and wind in the opposite
    // direction to resting paths. Reverse each cubic before comparison.
    const expected = [...resting.slice(0, 9).reverse(), ...resting.slice(9).reverse()];
    actual.forEach((segment, i) => {
      const [x0,y0,x1,y1,x2,y2,x3,y3] = expected[i];
      const reversed = [x3,y3,x2,y2,x1,y1,x0,y0];
      segment.forEach((value, j) => {
        const rendered = value * (j % 2 ? sy : sx);
        assert.ok(Math.abs(rendered - reversed[j]) < 1e-9, `${rendered} vs ${reversed[j]}`);
      });
    });
  }
});

test('uneven corners preserve small neighbors, mirror in RTL and allow sharp corners', () => {
  assert.equal(RoundedRectangle, roundedRectangle);
  assert.equal(UnevenRoundedRectangle, unevenRoundedRectangle);
  const options = {
    width: 100, height: 50, style: 'circular',
    cornerRadii: { topLeading: 80, bottomLeading: 8, bottomTrailing: 12 },
  };
  const ltr = draw(options);
  const rtl = draw({ ...options, layoutDirection: 'rightToLeft' });
  assert.deepEqual(ltr.cornerRadii, { topLeading: 42, topTrailing: 0, bottomLeading: 8, bottomTrailing: 12 });
  assert.deepEqual(rtl.cornerRadii, ltr.cornerRadii);
  assert.equal(cubics(ltr).length, 3);
  assert.deepEqual(cubics(ltr).at(-1).slice(-2), [42, 0]);
  assert.deepEqual(cubics(rtl).at(-1).slice(-2), [100, 42]);
});

test('insets keep corner centers fixed and collapse safely', () => {
  const options = { width: 100, height: 60, style: 'circular', cornerRadius: 20 };
  const inner = draw({ ...options, inset: 5 });
  assert.equal(inner.cornerRadii.topLeading, 15);
  assert.deepEqual(cubics(inner)[0].slice(0, 2), [95, 40]);
  assert.deepEqual(cubics(inner)[0].slice(-2), [80, 55]);
  assert.equal(cubics(draw({ ...options, inset: 22 })).length, 0);
  assert.equal(draw({ ...options, inset: 32 }).svgPath, 'M50 30Z');
  assert.equal(cubics(draw({ ...options, cornerRadius: -1 })).length, 0);
  assert.equal(cubics(draw({ ...options, width: 0 })).length, 0);
  for (const invalid of [{ width: -1 }, { inset: NaN }, { cornerRadius: Infinity }, { curve: 'unknown' }]) {
    assert.throws(() => draw({ ...options, ...invalid }), RangeError);
  }
});
