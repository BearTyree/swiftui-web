import assert from "node:assert/strict";
import test from "node:test";
import { attachTabBarMinimizeBehavior } from "../dist/tab-bar-minimize.js";

function fixture(top = 0) {
  const media = Object.assign(new EventTarget(), { matches: true });
  const frames = new Map();
  let time = 0, frame = 0;
  const view = Object.assign(new EventTarget(), {
    matchMedia(query) { media.media = query; return media; },
    performance: { now: () => time },
    requestAnimationFrame(fn) { frames.set(++frame, fn); return frame; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const ownerDocument = { defaultView: view };
  const scrollView = Object.assign(new EventTarget(), {
    ownerDocument, scrollTop: top, clientHeight: 400, scrollHeight: 900,
  });
  const attributes = new Map();
  const host = {
    ownerDocument,
    getAttribute: key => attributes.get(key) ?? null,
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: key => attributes.delete(key),
    toggleAttribute: (key, on) => on ? attributes.set(key, "") : attributes.delete(key),
  };
  function tick() {
    time += 16;
    for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(time);
  }
  return {
    host, scrollView, media, frames, tick,
    bind: options => attachTabBarMinimizeBehavior(scrollView, host, options),
    scroll(y, flush = true) {
      scrollView.scrollTop = y;
      scrollView.dispatchEvent(new Event("scroll"));
      if (flush) tick();
    },
    compact(matches) {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    },
  };
}

test("tab bar starts expanded at a restored offset and filters scroll jitter", () => {
  const { bind, host, scroll } = fixture(150);
  const changes = [];
  const bar = bind({ onChange: value => changes.push(value) });
  for (const y of [160, 178, 172, 181, 185]) scroll(y);
  assert.equal(bar.isMinimized, false);
  scroll(186);
  assert.equal(host.getAttribute("data-minimized"), "");
  for (const y of [202, 197, 210, 198, 197]) scroll(y);
  assert.equal(bar.isMinimized, true);
  scroll(196);
  assert.equal(host.getAttribute("data-minimized"), null);
  assert.deepEqual(changes, [true, false]);
  bar.dispose();
});

test("elastic scroll at either boundary contributes no travel or reversal", () => {
  const { bind, scroll } = fixture();
  const bar = bind({ minimizeDistance: 8, expandDistance: 16 });
  for (const y of [-47, -30, -5, 0, 7]) scroll(y);
  assert.equal(bar.isMinimized, false);
  scroll(8);
  assert.equal(bar.isMinimized, true);
  scroll(0);
  assert.equal(bar.isMinimized, false, "the top always reveals the tabs");
  for (const y of [470, 550, 540, 502, 500]) scroll(y);
  assert.equal(bar.isMinimized, true);
  bar.expand();
  for (const y of [560, 500]) scroll(y);
  assert.equal(bar.isMinimized, false);
  bar.dispose();
});

test("explicit expansion and a change of layout reset pending travel", () => {
  const { bind, scroll, compact, media, tick, frames } = fixture();
  const bar = bind({ compactQuery: "(width < 640px)" });
  assert.equal(media.media, "(width < 640px)");
  scroll(85, false);
  bar.expand();
  tick();
  scroll(105);
  assert.equal(bar.isMinimized, false);
  scroll(170);
  assert.equal(bar.isMinimized, true);
  compact(false);
  assert.equal(bar.isMinimized, false);
  scroll(250, false);
  assert.equal(frames.size, 0);
  compact(true);
  scroll(265);
  assert.equal(bar.isMinimized, false);
  scroll(300);
  assert.equal(bar.isMinimized, true);
  bar.dispose();
});

test("dispose cancels a queued frame and restores the original attribute", () => {
  const { host, bind, scroll, compact, frames } = fixture();
  host.setAttribute("data-minimized", "original");
  const bar = bind();
  assert.equal(host.getAttribute("data-minimized"), null);
  scroll(100, false);
  assert.equal(frames.size, 1);
  bar.dispose();
  bar.dispose();
  compact(false);
  compact(true);
  bar.expand();
  scroll(240);
  assert.equal(frames.size, 0);
  assert.equal(host.getAttribute("data-minimized"), "original");
});

test("never does not observe scrolling and invalid thresholds are rejected", () => {
  const { bind, scroll, frames } = fixture();
  for (const value of [0, -2, NaN, Infinity]) {
    assert.throws(() => bind({ minimizeDistance: value }), RangeError);
    assert.throws(() => bind({ expandDistance: value }), RangeError);
  }
  const bar = bind({ behavior: "never" });
  scroll(150, false);
  assert.equal(frames.size, 0);
  assert.equal(bar.isMinimized, false);
  bar.dispose();
});
