import assert from "node:assert/strict";
import test from "node:test";
import { roundedRectangle, unevenRoundedRectangle } from "../dist/geometry.js";
import { glassConnected, glassUnion } from "../dist/glass-union.js";

const rect = (x, y, width = 40, height = 40, radius = Math.min(width, height) / 2) =>
  ({ x, y, width, height, radius });

function bridges(rects, spacing, inset) {
  return glassUnion(rects, spacing, inset).split("Z").slice(rects.length, -1).map(d => {
    const curves = [];
    let p;
    for (const [, cmd, data] of d.matchAll(/([MLC])([^MLC]+)/g)) {
      const values = data.split(" ").map(Number);
      assert.ok(values.every(Number.isFinite));
      if (cmd === "C") curves.push([...p, ...values]);
      p = values.slice(-2);
    }
    return curves;
  });
}

function sample(c, t) {
  const u = 1 - t;
  return [0,1].map(i => u**3*c[i] + 3*u*u*t*c[i+2] + 3*u*t*t*c[i+4] + t**3*c[i+6]);
}

function area(curves) {
  const points = curves.flatMap(c => Array.from({ length: 17 }, (_, i) => sample(c, i / 16)));
  return points.reduce((sum, [x,y], i) => {
    const [u,v] = points.at(i - 1);
    return sum + (u*y - v*x) / 2;
  }, 0);
}

test("glass bodies retain the shared continuous and circular curves in parent coordinates", () => {
  for (const [width, height, circular] of [[140,44], [44,140], [44,44], [44,44,false], [140,44,true]]) {
    const lens = { ...rect(0, 0, width, height), circular };
    const style = (circular ?? (width === height)) ? "circular" : "continuous";
    const expected = roundedRectangle({ width, height, cornerRadius: 22, style }).svgPath;
    assert.equal(glassUnion([lens], 16), expected);
    let i = 0;
    const moved = expected.replace(/[\d.]+/g, n => String(Number(n) + (i++ % 2 ? 2.5 : -20)));
    assert.equal(glassUnion([{ ...lens, x: -20, y: 2.5 }], 16), moved);
  }
});

test("physical corner radii govern both the glass outline and its joining distance", () => {
  const cornerRadii = { topLeading: 2, topTrailing: 36, bottomTrailing: 4, bottomLeading: 16 };
  const a = { ...rect(0,0,100,40,0), cornerRadii };
  assert.equal(glassUnion([a],16), unevenRoundedRectangle({ width: 100, height: 40, cornerRadii }).svgPath);
  const top = rect(104,-10,20,20), bottom = rect(104,30,20,20);
  assert.equal(glassConnected(a,top,10), false);
  assert.equal(glassConnected(a,bottom,10), true);
  assert.equal(bridges([a,top],10).length, 0);
  assert.ok(area(bridges([a,bottom],10)[0]) > 0);
});

test("spacing tests the outlines, including containment, empty and disjoint controls", () => {
  const a = rect(0,0);
  for (const [b, spacing, joined] of [
    [rect(56,0), 16, false], [rect(55.99,0), 16, true],
    [rect(40,0), 0, false], [rect(39.5,0), 0, true],
    [rect(40,40), 16, false], [rect(40,40), 17, true],
    [rect(10,10,10,10), 0, true], [rect(0,0,0,20), 16, false],
  ]) {
    assert.equal(glassConnected(a, b, spacing), joined);
    assert.equal(glassConnected(b, a, spacing), joined);
  }
  assert.equal(glassConnected(rect(-80,0,200,40), a, 0), true);
  assert.equal(glassUnion([], 16), "");
  assert.equal(glassUnion([a], 16, 20), "");
  assert.equal(bridges([a, rect(30,0)], 0).length, 0);
  assert.equal(bridges([a, rect(56,0)], 16).length, 0);
  assert.equal(bridges([a, rect(46,0), rect(92,0), rect(200,0)], 16).length, 2);
  assert.throws(() => glassUnion([rect(NaN,0)], 16), RangeError);
  assert.throws(() => glassUnion([a], Infinity), RangeError);
});

test("a neck starts at zero width and widens smoothly through contact and overlap", () => {
  function width(distance, inset = 0) {
    const [[top, bottom]] = bridges([rect(0,0), rect(distance,0)], 16, inset);
    const [x,y] = sample(top, .5);
    assert.ok(Math.abs(x - (20 + distance / 2)) < 1e-9);
    assert.ok(y > top[1], "the upper bridge bows inwards");
    return sample(bottom,.5)[1] - y;
  }
  assert.ok(width(56 - 1e-6) < .01);
  let previous = 0;
  for (let d = 55.75; d >= .25; d -= .25) {
    const w = width(d);
    assert.ok(w > previous && w < 40);
    assert.ok(width(d, .75) < w);
    previous = w;
  }
  assert.ok(Math.abs(width(40.001) - width(39.999)) < .01);
  for (const d of [53, 48, 40, 30])
    assert.ok(Math.abs(width(d) - width(d, .75) - 1.5) < 1e-9, "rim continues around the neck");
});

test("two long flat sides meet first at the middle of the shared span", () => {
  const pill = rect(0,0,150,40);
  let previous = 0;
  for (const d of [55.999999, 55, 52, 48, 44, 40, 36]) {
    const [curves] = bridges([pill, rect(0,d,150,40)], 16);
    const [x,y] = sample(curves[0],.5), [u,v] = sample(curves[1],.5);
    assert.ok(Math.abs(x + u - 150) < 1e-9 && Math.abs(y-v) < 1e-9);
    const width = Math.abs(u-x);
    if (!previous) assert.ok(width < .1);
    assert.ok(width > previous);
    previous = width;
  }
});

test("unequal circles meet the bridge tangentially along arbitrary axes", () => {
  const a = rect(-20,-20), radius = 12;
  for (const distance of [12, 32, 44]) {
    let reference;
    for (let i = 0; i < 24; ++i) {
      const x = distance * Math.cos(i * Math.PI / 12), y = distance * Math.sin(i * Math.PI / 12);
      const b = rect(x - radius, y - radius, 24, 24);
      const [curves] = bridges([a,b], 16);
      const signed = area(curves);
      assert.ok(signed > 0 && Math.abs((reference ??= signed) - signed) < 1e-8);
      const [u,v,h,k,p,q,w,z] = curves[0];
      assert.ok(Math.abs(Math.hypot(u,v) - 20) < 1e-9);
      assert.ok(Math.abs(Math.hypot(w-x,z-y) - radius) < 1e-9);
      assert.ok(Math.abs(u*(h-u) + v*(k-v)) < 1e-9);
      assert.ok(Math.abs((w-x)*(p-w) + (z-y)*(q-z)) < 1e-9);
    }
  }
});

test("pills keep clockwise bridge winding across long sides, offsets and four-way crossings", () => {
  const pill = rect(0,0,180,40);
  for (const [a,b,count] of [
    [pill,rect(189,0),2], [pill,rect(15,48,155,40),2], [rect(0,0,40,180),rect(0,188),2],
    [pill,rect(70,-40,40,120),4], [rect(0,0,38,156,15),rect(-2,36,55,68),4],
  ]) {
    assert.ok(glassConnected(a,b,16));
    const [curves] = bridges([a,b],16), [reverse] = bridges([b,a],16);
    assert.equal(curves.length, count);
    assert.ok(area(curves) > 0);
    assert.ok(Math.abs(area(curves) - area(reverse)) < 1e-8);
  }
});
