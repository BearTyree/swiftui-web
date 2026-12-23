import assert from "node:assert/strict";
import test from "node:test";
import { attachRoundedClip } from "../dist/clip.js";
import { roundedRectangle, unevenRoundedRectangle } from "../dist/geometry.js";

function layer(clip = "", priority = "") {
  const style = {
    clip, priority, writes: 0,
    getPropertyValue() { return this.clip; },
    getPropertyPriority() { return this.priority; },
    setProperty(name, value, importance) {
      assert.equal(name, "clip-path");
      this.clip = value;
      this.priority = importance;
      this.writes++;
    },
  };
  const view = {
    writingMode: "horizontal-tb",
    getComputedStyle() { return { writingMode: this.writingMode }; },
    ResizeObserver: class {
      constructor(callback) { view.notify = callback; }
      observe(target, options) {
        assert.equal(target, element);
        assert.deepEqual(options, { box: "border-box" });
      }
      disconnect() { view.disconnects++; }
    },
    disconnects: 0,
  };
  const element = {
    style, ownerDocument: { defaultView: view },
    offsetWidth: 120, offsetHeight: 44,
    getBoundingClientRect() { assert.fail("transformed viewport bounds are unsuitable"); },
  };
  function resize(inlineSize, blockSize) {
    view.notify([{ target: element, borderBoxSize: [{ inlineSize, blockSize }] }]);
  }
  return { element, view, style, resize };
}

test("clip uses local border-box CSS pixels and skips identical observer deliveries", () => {
  const { element, view, style, resize } = layer();
  let reads = 0;
  const clip = attachRoundedClip(element, { get cornerRadius() { reads++; return 12; } });
  assert.equal(style.clip, roundedRectangle({ width: 120, height: 44, cornerRadius: 12 }).clipPath);
  const initialReads = reads;
  resize(120, 44);
  assert.equal(reads, initialReads);
  assert.equal(style.writes, 1);
  resize(120.25, 44.5);
  assert.equal(style.clip, roundedRectangle({ width: 120.25, height: 44.5, cornerRadius: 12 }).clipPath);
  view.writingMode = "vertical-rl";
  resize(44.5, 120.25);
  assert.equal(style.writes, 2);
  view.writingMode = "sideways-lr";
  resize(48, 96);
  assert.equal(style.clip, roundedRectangle({ width: 96, height: 48, cornerRadius: 12 }).clipPath);
  clip.dispose();
  assert.equal(style.clip, "");
});

test("shape replacement keeps fractional dimensions and cleanup restores the inline declaration", () => {
  const { element, view, style, resize } = layer("circle(40%)", "important");
  const clip = attachRoundedClip(element, { cornerRadius: 8 });
  resize(100.5, 40);
  const shape = { cornerRadii: { topLeading: 12 }, inset: 2, layoutDirection: "rightToLeft" };
  clip.update(shape);
  assert.equal(style.clip, unevenRoundedRectangle({ ...shape, width: 100.5, height: 40 }).clipPath);
  assert.throws(() => clip.update({ cornerRadius: NaN }), RangeError);
  resize(80, 40);
  assert.equal(style.clip, unevenRoundedRectangle({ ...shape, width: 80, height: 40 }).clipPath);
  clip.dispose();
  clip.dispose();
  resize(90, 30);
  clip.update({ cornerRadius: 10 });
  assert.equal(view.disconnects, 1);
  assert.equal(style.clip, "circle(40%)");
  assert.equal(style.priority, "important");
});

test("missing borderBoxSize or observer falls back to layout offsets", () => {
  const { element, view, style } = layer();
  const options = { cornerRadius: 5 };
  const clip = attachRoundedClip(element, options);
  element.offsetWidth = 80;
  view.notify([{ target: element, contentRect: { width: 70, height: 34 } }]);
  assert.equal(style.clip, roundedRectangle({ ...options, width: 80, height: 44 }).clipPath);
  clip.dispose();
  delete view.ResizeObserver;
  const fixed = attachRoundedClip(element, options);
  element.offsetHeight = 52;
  fixed.update(options);
  assert.equal(style.clip, roundedRectangle({ ...options, width: 80, height: 52 }).clipPath);
  fixed.dispose();
});
