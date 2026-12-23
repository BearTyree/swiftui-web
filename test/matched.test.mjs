import assert from "node:assert/strict";
import test from "node:test";
import { matchedGeometryEffect } from "../dist/matched.js";

function surface() {
  const ownerDocument = {};
  const properties = new Map();
  const style = {
    setProperty(name, value, priority = "") {
      properties.set(name, { value, priority });
    },
    getPropertyValue: name => properties.get(name)?.value ?? "",
    getPropertyPriority: name => properties.get(name)?.priority ?? "",
  };
  let reads = 0;
  const source = {
    ownerDocument, left: 13.75, top: 20.125, width: 44.25, height: 44.125,
    getBoundingClientRect() { reads++; return this; },
  };
  const layer = {
    ownerDocument, style, contains: item => item === layer,
    left: 166.5, top: 325, width: 360.5, height: 258.75,
    getBoundingClientRect() {
      reads++;
      assert.equal(style.getPropertyValue("transform"), "none");
      return this;
    },
  };
  return { layer, source, style, reads: () => reads };
}

const numbers = value => value.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g).map(Number);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`);

test("fractional rectangles and uniform radii match during drag and reversal without reading layout", () => {
  const { layer, source, style, reads } = surface();
  const effect = matchedGeometryEffect(layer, source, { sourceRadius: 6, radius: 24 });
  for (const p of [0, 0.01, 0.55, 0.25, 1.05, 0.999, 0]) {
    effect.set(p);
    const mix = (a, b) => a + p * (b - a);
    const [x, y, sx, sy] = numbers(style.getPropertyValue("transform"));
    close(layer.left + x, mix(source.left, layer.left));
    close(layer.top + y, mix(source.top, layer.top));
    close(layer.width * sx, mix(source.width, layer.width));
    close(layer.height * sy, mix(source.height, layer.height));
    const [rx, ry] = numbers(style.getPropertyValue("border-radius"));
    close(rx * sx, mix(6, 24));
    close(ry * sy, mix(6, 24));
  }
  effect.set(1);
  assert.equal(style.getPropertyValue("transform"), "none");
  assert.equal(style.getPropertyValue("border-radius"), "24px");
  assert.equal(reads(), 2);
  effect.dispose();
});

test("CSS corners are measured once per endpoint, including percentage radii", () => {
  const { layer, source, style, reads } = surface();
  let cssReads = 0;
  let sourceRadius = "25%";
  layer.ownerDocument.defaultView = { getComputedStyle(el) {
    cssReads++;
    return { borderTopLeftRadius: el === source ? sourceRadius : "25px" };
  }};
  style.setProperty("clip-path", "inset(0)", "important");
  const match = matchedGeometryEffect(layer, source);
  for (const p of [0, .25, .5, .8, .25, 0]) {
    match.set(p);
    const [, , sx] = numbers(style.getPropertyValue("transform"));
    const [rx] = numbers(style.getPropertyValue("border-radius"));
    close(rx * sx, source.height * .25 * (1 - p) + 25 * p);
    assert.equal(style.getPropertyValue("clip-path").match(/C/g).length, 12);
  }
  assert.equal(cssReads, 2);
  assert.equal(reads(), 2);
  sourceRadius = "8px";
  match.refresh();
  const [, , sx] = numbers(style.getPropertyValue("transform"));
  const [rx] = numbers(style.getPropertyValue("border-radius"));
  close(rx * sx, 8);
  assert.equal(cssReads, 4);
  match.dispose();
  assert.equal(style.getPropertyValue("clip-path"), "inset(0)");
  assert.equal(style.getPropertyPriority("clip-path"), "important");
});

test("refresh measures layout after reveal and resizing, retaining the current progress", () => {
  const { layer, source, style } = surface();
  layer.width = 0;
  const effect = matchedGeometryEffect(layer, source, { initialProgress: 0.25 });
  assert.equal(style.getPropertyValue("transform"), "none");
  layer.width = 250;
  effect.refresh();
  const initial = style.getPropertyValue("transform");
  assert.match(initial, /scale/);
  effect.refresh();
  assert.equal(style.getPropertyValue("transform"), initial);
  source.left += 20;
  effect.refresh();
  close(numbers(style.getPropertyValue("transform"))[0] - numbers(initial)[0], 15);
  assert.equal(effect.progress, 0.25);
  source.width = 0;
  effect.refresh();
  assert.equal(style.getPropertyValue("transform"), "none");
  effect.dispose();
});

test("far overshoot cannot flip either axis or create invalid radii", () => {
  const { layer, source, style } = surface();
  source.height = 800;
  const effect = matchedGeometryEffect(layer, source, { sourceRadius: 1000, radius: 0 });
  for (const p of [-4, 4]) {
    effect.set(p);
    const [, , sx, sy] = numbers(style.getPropertyValue("transform"));
    close(Math.min(sx * layer.width, sy * layer.height), 1);
    assert.ok(numbers(style.getPropertyValue("border-radius")).every(value => value >= 0));
  }
  effect.dispose();
});

test("invalid edits, disposal and rebinding preserve style ownership", () => {
  const { layer, source, style, reads } = surface();
  style.setProperty("transform", "rotate(3deg)", "important");
  assert.throws(() => matchedGeometryEffect(layer, layer), TypeError);
  assert.throws(() => matchedGeometryEffect(layer, source, { radius: -1 }), RangeError);
  const effect = matchedGeometryEffect(layer, source);
  assert.throws(() => matchedGeometryEffect(layer, source), /already/);
  assert.throws(() => effect.set(NaN), RangeError);
  assert.equal(effect.progress, 0);
  effect.dispose();
  assert.equal(style.getPropertyValue("transform"), "rotate(3deg)");
  assert.equal(style.getPropertyPriority("transform"), "important");
  const replacement = matchedGeometryEffect(layer, source, { initialProgress: 1 });
  effect.set(0.5);
  effect.refresh();
  effect.dispose();
  assert.equal(style.getPropertyValue("transform"), "none");
  assert.equal(reads(), 4);
  replacement.dispose();
});
