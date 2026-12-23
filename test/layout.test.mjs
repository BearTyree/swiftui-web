import assert from "node:assert/strict";
import test from "node:test";
import { animateLayout } from "../dist/layout.js";

function row(top, media = new EventTarget()) {
  return {
    top, displayed: null, isConnected: true,
    ownerDocument: { defaultView: { matchMedia: () => media } },
    getBoundingClientRect() {
      return { left: 0, top: this.displayed ?? this.top, width: 200, height: 52 };
    },
    animate(frames, options) {
      const effect = { frames, options };
      effect.finished = new Promise((resolve, reject) => {
        effect.finish = resolve;
        effect.cancel = () => { this.displayed = null; effect.cancelled = true; reject(); };
      });
      return this.effect = effect;
    },
  };
}

test("layout updates synchronously and shares normalized timing across surviving rows", async () => {
  const a = row(0), b = row(52), c = row(104), d = row(156);
  const rows = [a, b, c, d];
  const done = animateLayout(rows, () => {
    a.top = 104;
    b.top = 0;
    c.isConnected = false;
  });
  assert.equal(a.effect.frames[0].transform, "translate(0px, -104px)");
  assert.equal(b.effect.frames[0].transform, "translate(0px, 52px)");
  assert.equal(a.effect.frames.at(-1).transform, "translate(0px, 0px)");
  assert.equal(a.effect.options.duration, b.effect.options.duration);
  assert.equal(a.effect.options.composite, "add");
  assert.equal(c.effect, undefined);
  assert.equal(d.effect, undefined);
  a.effect.finish();
  b.effect.finish();
  await done;
});

test("interrupted reorders measure the previous presentation position before cancellation", async () => {
  const item = row(0);
  const first = animateLayout([item], () => { item.top = 100; });
  const original = item.effect;
  item.displayed = 39.5;
  const second = animateLayout([item], () => { item.top = 0; });
  assert.ok(original.cancelled);
  assert.equal(item.effect.frames[0].transform, "translate(0px, 39.5px)");
  await first;
  const latest = item.effect;
  await animateLayout([item], () => { item.isConnected = false; });
  assert.ok(latest.cancelled);
  await second;
});

test("enabling reduced motion cancels the group and skips later playback", async () => {
  const media = new EventTarget();
  const item = row(0, media);
  const moving = animateLayout([item], () => { item.top = 100; });
  const effect = item.effect;
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  await moving;
  assert.ok(effect.cancelled);
  await animateLayout([item], () => { item.top = 0; });
  assert.equal(item.top, 0);
  assert.equal(item.effect, effect);
});
