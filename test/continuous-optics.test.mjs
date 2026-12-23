import assert from "node:assert/strict";
import test from "node:test";
import { glassField, roundedRectangle } from "../dist/core.js";

// Use the serialized clip path as an independent oracle for lens geometry.
function topLeft(width, height, cornerRadius) {
  const { svgPath } = roundedRectangle({ width, height, cornerRadius });
  const curves = [];
  let start;
  for (const [, cmd, data] of svgPath.matchAll(/([MLC])([^MLCZ]+)/g)) {
    const points = data.split(" ").map(Number);
    if (cmd === "C") curves.push([...start, ...points]);
    start = points.slice(-2);
  }
  return curves.slice(6, 9);
}

function nearest(c, x, y) {
  const at = (t, i) => (1-t)**3*c[i] + 3*(1-t)**2*t*c[i+2] + 3*(1-t)*t*t*c[i+4] + t**3*c[i+6];
  const squared = t => (x-at(t,0))**2 + (y-at(t,1))**2;
  let lo = 0, hi = 1;
  for (let n = 0; n < 48; n++) {
    const a = (2*lo + hi)/3, b = (lo + 2*hi)/3;
    if (squared(a) < squared(b)) hi = b;
    else lo = a;
  }
  const t = (lo + hi)/2;
  const dx = x-at(t,0), dy = y-at(t,1);
  return { dx, dy, distance: Math.hypot(dx, dy) };
}

test("refraction and highlights follow the rendered continuous corner", t => {
  let samples = 0, worst = 0;
  for (const [w,h,r] of [[700,54,27], [54,160,27], [180,120,30], [48,48,10]]) {
    const lens = glassField(w,h,r,2);
    const curves = topLeft(w,h,r);
    const extent = curves.at(-1)[6], depth = curves[0][1];
    const short = Math.min(w, h), bevel = Math.min(19.47, short*.3504);
    const amplitude = Math.min(short,64)*.62456;
    for (let y = 0; y < depth*2-1; y += 3) {
      for (let x = 0; x < extent*2-1; x += 3) {
        const point = curves.map(c => nearest(c,(x+.5)/2,(y+.5)/2))
          .sort((a,b) => a.distance-b.distance)[0];
        const {dx,dy,distance:d} = point;
        const i = y*lens.width+x;
        const ox = lens.offsets[2*i]/2, oy = lens.offsets[2*i+1]/2;
        if (dx + dy < 0) {
          assert.equal(Math.hypot(ox,oy,lens.highlights[i]),0);
          continue;
        }
        if (d > Math.min(.4*r, .6*bevel)) continue;
        const shift = amplitude*(1-(d/bevel)**.58854)**1.75033;
        const light = d < 1 ? (dy/d)**1.42 * (.94-.66*d) : 0;
        worst = Math.max(worst, Math.hypot(ox-shift*dx/d,oy-shift*dy/d));
        assert.ok(Math.abs(light-lens.highlights[i]) < .001);
        samples++;
      }
    }
  }
  t.diagnostic(`${samples} rays, peak displacement error ${worst.toFixed(5)} pt`);
  assert.ok(samples > 300 && worst < .015);
});

test("circular controls stay round and both profiles accept an explicit corner style", () => {
  const offsets = (width, opts) => glassField(width,45,22.5,1,opts).offsets;
  const circle = {cornerStyle:"circular"}, curve = {cornerStyle:"continuous"};
  assert.deepEqual(offsets(45), offsets(45,circle));
  assert.notDeepEqual(offsets(45), offsets(45,curve));
  assert.deepEqual(offsets(107), offsets(107,curve));
  assert.notDeepEqual(offsets(107), offsets(107,circle));
  const physical = {profile:"physical"};
  assert.deepEqual(offsets(107,physical), offsets(107,{...physical,...circle}));
  assert.notDeepEqual(offsets(107,physical), offsets(107,{...physical,...curve}));
  assert.throws(() => offsets(107,{cornerStyle:"invalid"}), RangeError);
});

test("odd-sized lenses keep mirrored rays and rotate through a quarter turn", () => {
  for (const [w,h,r] of [[107,45,22.5],[65,49,100],[149,53,8]]) {
    const a = glassField(w,h,r,1).offsets, b = glassField(h,w,r,1).offsets;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y*w+x)*2, j = (x*h+h-1-y)*2;
        assert.ok(Math.abs(a[i] - b[j+1]) < 1e-5 && Math.abs(a[i+1] + b[j]) < 1e-5);
        const k = a.length - 2 - i;
        assert.ok(Math.abs(a[i] + a[k]) < 1e-5 && Math.abs(a[i+1] + a[k+1]) < 1e-5);
      }
    }
  }
});
