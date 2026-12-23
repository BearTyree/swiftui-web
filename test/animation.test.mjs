import assert from "node:assert/strict";
import test from "node:test";
import { Animation, captureAnimation, contentTransition, Transition, withAnimation } from "../dist/animation.js";
import { Spring } from "../dist/spring.js";

function surface(id, left, width = 100, media = new EventTarget()) {
  return {
    isConnected: true,
    ownerDocument: { defaultView: { matchMedia: () => media } },
    dataset: { animationId: id }, left, width, reads: 0,
    getBoundingClientRect() {
      this.reads++;
      return { left: this.presentation ?? this.left, top: 0, width: this.width, height: 30 };
    },
    animate(frames, options) {
      const view = this;
      return this.effect = {
        frames, options, currentTime: 0,
        cancel() { this.cancelled = true; view.presentation = undefined; },
      };
    },
  };
}

test("withAnimation groups keyed replacements, retained nodes and staged targets", async () => {
  const start = surface("cover", 10, 50), end = surface("cover", 20);
  const row = surface("", 90), inserted = surface("", 40);
  const calls = [];
  const opacity = { async animate(...args) { calls.push(args); return "finished"; } };
  let children = [start, row];
  const root = { querySelectorAll: () => children };
  const spring = Spring.snappy();
  const done = withAnimation(root, ({ set }) => {
    children = [end, row, inserted];
    row.left = 10;
    set(opacity, 0.1);
    set(opacity, 1);
    assert.deepEqual(calls, []);
  }, { spring });
  assert.deepEqual(calls, [[1, { spring }]]);
  assert.equal(end.effect.frames[0].transform, "translate(-10px, 0px) scale(0.5, 1)");
  assert.equal(row.effect.frames[0].transform, "translate(80px, 0px) scale(1, 1)");
  assert.equal(end.effect.frames.at(-1).transform, "translate(0px, 0px) scale(1, 1)");
  assert.equal(row.effect.options.duration, end.effect.options.duration);
  assert.equal(inserted.reads, 0);
  assert.equal(start.effect, undefined);
  end.effect.onfinish();
  row.effect.onfinish();
  assert.equal(await done, "finished");
});

test("matched child motion compensates for a parent's position and size", async () => {
  const outer = surface("", 5, 100), inner = surface("", 15, 40);
  inner.parentElement = outer;
  const done = withAnimation([inner, outer, inner], () => {
    outer.left = 30;
    outer.width = 200;
    inner.left = 50;
  });
  assert.equal(inner.reads, 2);
  assert.equal(outer.effect.frames[0].transform, "translate(-25px, 0px) scale(0.5, 1)");
  assert.equal(inner.effect.frames[0].transform, "translate(0px, 0px) scale(2, 1)");
  outer.effect.onfinish();
  inner.effect.onfinish();
  assert.equal(await done, "finished");
});

test("retargeting samples presentation and carries signed velocity through a reversal", async () => {
  const view = surface("", 0);
  const spring = Spring.smooth({ duration: 0.5 });
  const first = withAnimation([view], () => { view.left = 120; }, { spring });
  const old = view.effect;
  const stale = old.onfinish;
  old.currentTime = 90;
  const { velocity, value } = spring.sample({ from: 0, to: 120, time: 0.09 });
  view.presentation = value;
  const second = withAnimation([view], () => { view.left = 0; }, { spring });
  assert.equal(await first, "interrupted");
  stale();
  const { frames, options } = view.effect;
  assert.equal(frames[0].transform, `translate(${value}px, 0px) scale(1, 1)`);
  const x = frame => Number(/translate\(([^p]+)px/.exec(frame.transform)[1]);
  assert.ok(x(frames[1]) > value);
  for (const frame of frames) {
    const time = frame.offset * options.duration / 1000;
    const predicted = spring.value({ time, from: value, to: 0, initialVelocity: velocity });
    assert.ok(Math.abs(predicted - x(frame)) < 0.05);
  }
  view.effect.onfinish();
  assert.equal(await second, "finished");
});

test("transaction honors reduced motion during playback, no-WAAPI and unmapped elements", async () => {
  const media = new EventTarget();
  const view = surface("", 0, 20, media);
  const missing = surface("", 0);
  delete missing.animate;
  const done = withAnimation([view, missing], () => { view.left = 20; });
  assert.equal(missing.reads, 0);
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  assert.equal(await done, "finished");
  assert.equal(view.effect.cancelled, true);
  let value = 0;
  const scalar = { set(target) { value = target; } };
  await withAnimation([view], ({ set }) => { view.left = 0; set(scalar, 9); });
  assert.equal(value, 9);
  assert.equal(view.reads, 2);
});

test("rejects ambiguous matches and releases partial playback after failure", async () => {
  const a = surface("x", 0), b = surface("x", 20);
  let called = false;
  await assert.rejects(withAnimation({ querySelectorAll: () => [a, b] }, () => { called = true; }), /Duplicate/);
  assert.equal(called, false);
  b.animate = () => { throw new Error("unavailable"); };
  await assert.rejects(withAnimation([a, b], () => { a.left = 30; b.left = 50; }), /unavailable/);
  assert.equal(a.effect.cancelled, true);
});

function label(value) {
  const text = surface("", 0);
  text.textContent = value;
  const spans = [];
  text.ownerDocument.createElement = () => {
    const span = Object.assign(surface("", 0), {
      style: {}, setAttribute(key, value) { this[key] = value; },
      append(...children) { this.children = children; },
      replaceWith(next) { this.parentElement.textContent = next; this.parentElement = null; },
      attachShadow() { return this.shadow = {}; },
    });
    spans.push(span);
    return span;
  };
  text.replaceChildren = wrapper => { wrapper.parentElement = text; };
  return { text, spans };
}

test("numeric content keeps unchanged digits still, coalesces updates and cancels old layers", async () => {
  const { text, spans } = label("121");
  const first = contentTransition(text, 122);
  assert.equal(contentTransition(text, 122), first);
  const [wrapper, stack, incoming, outgoing] = spans;
  assert.deepEqual(wrapper.children, ["12", stack, ""]);
  assert.equal(incoming.textContent, "2");
  assert.equal(outgoing["aria-hidden"], "true");
  assert.equal(outgoing.shadow.textContent, "1");
  assert.equal(incoming.effect.frames[0].transform, "translateY(0.6em)");
  const second = contentTransition(text, 120);
  assert.equal(await first, "interrupted");
  assert.equal(incoming.effect.cancelled, true);
  assert.equal(outgoing.effect.cancelled, true);
  assert.equal(spans[6].effect.frames[0].transform, "translateY(-0.6em)");
  spans[6].effect.onfinish();
  assert.equal(await second, "finished");
  assert.equal(text.textContent, "120");
});

test("text fallback updates safely with reduced motion, missing animation or a detached host", async () => {
  const { text, spans } = label(" A ");
  await contentTransition(text, "<span>not markup</span>", { accessibilityReduceMotion: true });
  assert.equal(text.textContent, "<span>not markup</span>");
  text.isConnected = false;
  await contentTransition(text, "B");
  text.isConnected = true;
  delete text.animate;
  await contentTransition(text, 0);
  assert.equal(text.textContent, "0");
  assert.equal(spans.length, 0);
});

test("a framework replacing the text mid-transition cannot strand the next render", async () => {
  const { text, spans } = label("one");
  const first = contentTransition(text, "two");
  spans[0].parentElement = null;
  text.textContent = "three";
  const second = contentTransition(text, "two", { accessibilityReduceMotion: true });
  assert.equal(await first, "interrupted");
  assert.equal(await second, "finished");
  assert.equal(text.textContent, "two");
});

test("presets and transition descriptors serialize across framework renders", () => {
  for (const name of ["snappy", "smooth", "bouncy"]) {
    const args = { duration: 0.45, extraBounce: 0.05 };
    assert.deepEqual(Animation[name](args), { spring: Spring[name](args) });
  }
  assert.equal(Transition.move("bottom"), "move-bottom");
  assert.equal(Transition.identity, "identity");
});

test("an initially empty list fades keyed insertions and supports per-view and group overrides", async () => {
  let children = [];
  const root = { querySelectorAll: () => children };
  const fade = surface("row", 10), move = surface("", 20), skip = surface("instant", 30);
  move.dataset.transition = Transition.move("bottom");
  skip.dataset.transition = Transition.identity;
  const done = withAnimation(root, () => { children = [fade, move, skip]; });
  assert.deepEqual(fade.effect.frames[0], { offset: 0, opacity: 0 });
  assert.equal(fade.effect.frames.at(-1).opacity, 1);
  assert.equal(move.effect.frames[0].transform, "translate(0px, 30px) scale(1, 1)");
  assert.equal(move.effect.frames.at(-1).transform, "translate(0px, 0px) scale(1, 1)");
  assert.equal(skip.effect, undefined);
  fade.effect.onfinish();
  move.effect.onfinish();
  assert.equal(await done, "finished");
  const disabled = surface("disabled", 30);
  disabled.dataset.transition = Transition.scale;
  await withAnimation(root, () => { children.push(disabled); }, { transition: false });
  assert.equal(disabled.effect, undefined);
});

test("a deferred capture advances the previous timeline through the actual DOM commit", async () => {
  const row = surface("x", 0);
  const root = { querySelectorAll: () => [row] };
  const spring = Spring.smooth({ duration: 0.5 });
  const done = withAnimation(root, () => { row.left = 120; }, { spring });
  const effect = row.effect;
  effect.currentTime = 0;
  row.presentation = 0;
  const pending = captureAnimation(root);
  effect.currentTime = 90;
  row.left = 0;
  const commit = pending.commit({ spring });
  assert.equal(pending.commit(), commit);
  assert.equal(await done, "interrupted");
  const predicted = spring.value({ from: 0, to: 120, time: 0.09 });
  const current = parseFloat(row.effect.frames[0].transform.slice("translate(".length));
  assert.ok(Math.abs(current - predicted) < 1e-6);
  pending.cancel();
  assert.equal(await commit, "interrupted");
  assert.equal(row.effect.cancelled, true);
  const discarded = captureAnimation(root);
  discarded.set({ animate() { assert.fail("discarded targets must not animate"); } }, 1);
  discarded.cancel();
  assert.equal(await discarded.commit(), "interrupted");
});

test("a deferred commit rechecks reduce motion and validates new keys", async () => {
  const media = new EventTarget(), row = surface("x", 0, 60, media);
  let children = [row];
  const root = { querySelectorAll: () => children };
  const pending = captureAnimation(root);
  media.matches = true;
  row.left = 30;
  assert.equal(await pending.commit(), "finished");
  assert.equal(row.effect, undefined);
  media.matches = false;
  await assert.rejects(withAnimation(root, () => { children = [row, surface("x", 60)]; }), /Duplicate/);
});
