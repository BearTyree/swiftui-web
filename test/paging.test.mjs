import assert from "node:assert/strict";
import test from "node:test";
import { attachPagerMotion, attachPaging } from "../dist/paging.js";
import { attachDragGesture } from "../dist/pointer.js";
import { Spring } from "../dist/spring.js";

class Viewport extends EventTarget {
  clientWidth = 400;
  ownerDocument = new EventTarget();
  getBoundingClientRect() { return { width: this.clientWidth }; }
  captured;
  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture() { this.captured = undefined; }

  send(type, { timeStamp = 0, path = [], ...fields } = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, isPrimary: true, pointerType: "mouse", button: 0, clientX: 0, clientY: 0,
      deltaMode: 0, deltaX: 0, deltaY: 0, detail: 1, composedPath: () => [...path, this], ...fields,
    });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    this.dispatchEvent(event);
    return event.defaultPrevented;
  }
}

function setup() {
  const view = new Viewport(), drags = [], releases = [];
  const paging = attachPaging(view, {
    onDrag: fraction => drags.push(fraction),
    onRelease: (...args) => releases.push(args),
  });
  return { view, drags, releases, ...paging };
}

test("gesture begin predicate runs before capture for eligible pointers only", () => {
  const view = new Viewport();
  const calls = [];
  const detach = attachDragGesture(view, {
    shouldBegin(event) { calls.push(event.pointerId); return event.pointerId === 2; },
  });
  view.send("pointerdown", { button: 2 });
  view.send("pointerdown");
  assert.equal(view.captured, undefined);
  view.send("pointerdown", { pointerId: 2 });
  view.send("pointerdown", { pointerId: 3 });
  assert.equal(view.captured, 2);
  assert.deepEqual(calls, [1, 2]);
  detach();
});

test("touch, primary mouse and pen drag in viewport units, reserve native activation for taps", () => {
  for (const pointerType of ["touch", "mouse", "pen"]) {
    const { view, drags, releases, dispose } = setup();
    view.send("pointerdown", { pointerType, clientX: 300 });
    assert.equal(view.send("dragstart"), true);
    view.send("pointermove", { pointerType, clientX: 200, timeStamp: 100 });
    assert.deepEqual(drags, [0.25]);
    view.send("pointerup", { pointerType, clientX: 200, timeStamp: 110 });
    assert.equal(view.captured, undefined);
    assert.equal(releases[0][0], 1);
    assert.ok(Math.abs(releases[0][1] - 2.5) < 1e-8);
    assert.equal(view.send("click", { detail: 0 }), false);
    assert.equal(view.send("click"), true);
    view.send("pointerdown", { pointerType });
    view.send("pointerup", { pointerType, clientX: 2 });
    assert.equal(view.send("click"), false);
    assert.equal(releases.length, 1);
    dispose();
  }
});

test("fast flick advances, short hold returns, and direction reversal cannot skip a page", () => {
  const { view, drags, releases, dispose } = setup();
  view.send("pointerdown");
  view.send("pointerup", { clientX: 45, timeStamp: 40 });
  view.send("pointerdown");
  view.send("pointermove", { clientX: -40, timeStamp: 20 });
  view.send("pointerup", { clientX: -40, timeStamp: 500 });
  view.send("pointerdown");
  view.send("pointermove", { clientX: -250, timeStamp: 80 });
  view.send("pointerup", { clientX: -25, timeStamp: 100 });
  view.send("pointerdown");
  view.send("pointerup", { clientX: 1000, timeStamp: 120 });
  assert.deepEqual(releases.map(([direction]) => direction), [-1, 0, 0, -1]);
  assert.equal(drags.at(-1), -1);
  dispose();
});

test("a held 75px drag needs a quarter of the pickup width, even after resize", () => {
  for (const pointerType of ["mouse", "pen", "touch"]) {
    const { view, drags, releases, dispose } = setup();
    for (const width of [400, 300]) {
      view.clientWidth = width;
      view.send("pointerdown", { pointerType });
      view.send("pointermove", { pointerType, clientX: -75, timeStamp: 80 });
      view.clientWidth = 700 - width;
      view.send("pointerup", { pointerType, clientX: -75, timeStamp: 500 });
    }
    assert.deepEqual(drags, [75 / 400, 75 / 300]);
    assert.deepEqual(releases, [[0, 0], [1, 0]]);
    dispose();
  }
});

test("secondary, vertical and interactive input never start a preview", () => {
  const { view, drags, releases, dispose } = setup();
  for (const modifier of [{ button: 2 }, { ctrlKey: true }, { metaKey: true }]) {
    view.send("pointerdown", modifier);
    assert.equal(view.captured, undefined);
  }
  for (const selector of ["button", "a[href]", "[contenteditable]", "[data-paging-ignore]"]) {
    const path = [{ matches: () => false }, { matches: list => list.includes(selector) }];
    view.send("pointerdown", { path });
    assert.equal(view.captured, undefined);
    assert.equal(view.send("dragstart", { path }), false);
    assert.equal(view.send("wheel", { path, deltaX: 200 }), false);
  }
  view.send("pointerdown");
  view.send("pointermove", { clientY: 50, clientX: 10 });
  view.send("pointerup", { clientX: 300 });
  for (const payload of [{ deltaY: 1000 }, { deltaX: 100, deltaY: 200 }, { deltaX: 100, ctrlKey: true }]) {
    assert.equal(view.send("wheel", payload), false);
  }
  assert.deepEqual([drags, releases], [[], []]);
  dispose();
});

test("pinch, capture loss and disposal cancel a live preview once each", () => {
  const { view, releases, dispose, cancel } = setup();
  for (const reason of ["pinch", "lostpointercapture", "pointercancel", "cancel", "dispose"]) {
    view.send("pointerdown", { pointerType: "touch" });
    view.send("pointermove", { clientX: -200 });
    if (reason === "pinch") {
      view.send("pointerdown", { isPrimary: false, pointerId: 3, pointerType: "touch" });
      assert.equal(view.captured, undefined);
    }
    else if (reason === "cancel") cancel();
    else if (reason === "dispose") dispose();
    else view.send(reason);
    assert.equal(view.captured, undefined);
    view.send("pointerup", { clientX: 300 });
  }
  dispose();
  assert.equal(view.captured, undefined);
  assert.deepEqual(releases, Array(5).fill([0, 0]));
  assert.equal(view.send("wheel", { deltaX: 200 }), false);
});

test("wheel preview times out, momentum advances once, then a new stroke can reverse", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { view, drags, releases, dispose } = setup();
  assert.equal(view.send("wheel", { deltaX: 20 }), true);
  assert.deepEqual(drags, [0.05]);
  t.mock.timers.tick(180);
  assert.deepEqual(releases, [[0, 0]]);
  for (const [i, deltaX] of [30, 50, 100, 50, 10, 2].entries()) {
    t.mock.timers.tick(40);
    assert.equal(view.send("wheel", { deltaX, timeStamp: 40 * i }), true);
  }
  assert.deepEqual(drags, [0.05, 0.075, 0.2]);
  assert.deepEqual(releases, [[0, 0], [1, 3.125]]);
  t.mock.timers.tick(180);
  view.send("wheel", { deltaX: -1, deltaMode: 2 });
  assert.deepEqual(releases.at(-1), [-1, 0]);
  dispose();
  t.mock.timers.tick(180);
  assert.equal(releases.length, 3);
});

test("Shift+wheel accepts either physical axis, ordinary wheel does not hijack scroll", () => {
  const { view, drags, releases, dispose } = setup();
  assert.equal(view.send("wheel", { deltaY: 1, deltaMode: 1 }), false);
  assert.equal(view.send("wheel", { shiftKey: true, deltaX: -.05, deltaY: 1, deltaMode: 1 }), true);
  assert.deepEqual(drags, [0.1]);
  assert.deepEqual(releases, [[1, 0]]);
  dispose();
  const next = setup();
  assert.equal(next.view.send("wheel", { shiftKey: true, deltaX: -100 }), true);
  assert.deepEqual(next.releases, [[-1, 0]]);
  next.dispose();
});

test("taking over a wheel preview settles it, ignores simultaneous deltas and clears timers", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { view, releases, dispose } = setup();
  view.send("wheel", { deltaX: 10 });
  view.send("pointerdown");
  view.send("pointermove", { clientX: -150 });
  view.send("wheel", { deltaX: 150 });
  assert.deepEqual(releases, [[0, 0]]);
  view.send("pointerup", { clientX: -150 });
  view.send("wheel", { deltaX: 10 });
  dispose();
  t.mock.timers.tick(180);
  assert.deepEqual(releases, [[0, 0], [1, 0], [0, 0]]);
});

function track() {
  const element = new Viewport();
  let translate = "";
  element.style = {
    getPropertyValue: () => translate,
    getPropertyPriority: () => "",
    setProperty: (_, value) => { translate = value; },
  };
  element.animate = frames => element.effect = {
    frames, currentTime: 0, cancel() { this.cancelled = true; },
  };
  element.offset = () => parseFloat(translate);
  return element;
}

test("the pager transfers release velocity to the spring and samples it once at pickup", () => {
  const element = track(), steps = [];
  const pager = attachPagerMotion(element, { onStep: direction => steps.push(direction) });
  pager.onDrag(.75);
  assert.equal(element.offset(), -75);
  pager.onRelease(1, 3);
  assert.deepEqual(steps, [1]);
  const effect = element.effect;
  assert.equal(parseFloat(effect.frames[0].translate), 25);
  effect.currentTime = 70;
  const expected = Spring.smooth({ duration: .36 }).value({ from: 25, to: 0, initialVelocity: -300, time: .07 });
  pager.onDrag(-.1);
  assert.equal(element.offset(), expected + 10);
  assert.ok(effect.cancelled);
  pager.onDrag(-.25);
  assert.equal(element.offset(), expected + 25);
  pager.onRelease(0, 0);
  assert.equal(pager.isAnimating, true);
  assert.deepEqual(steps, [1]);
  pager.reset();
  assert.equal(element.offset(), 0);
  assert.equal(pager.isAnimating, false);
  pager.dispose();
  assert.equal(element.style.getPropertyValue("translate"), "");
});

test("discrete turns can reverse a running spring, jump to a selected page and dispose", async () => {
  const element = track(), steps = [];
  const pager = attachPagerMotion(element, { onStep: direction => steps.push(direction) });
  const next = pager.step(1);
  element.effect.currentTime = 120;
  const state = Spring.smooth({ duration: .36 }).sample({ from: 100, to: 0, time: .12 });
  const previous = pager.step(-1);
  assert.equal(await next, "interrupted");
  assert.equal(parseFloat(element.effect.frames[0].translate), state.value - 100);
  assert.ok(parseFloat(element.effect.frames[1].translate) < state.value - 100, "keeps velocity on reversal");
  element.effect.onfinish();
  assert.equal(await previous, "finished");
  const jump = pager.step(1, () => steps.push("jump"));
  pager.dispose();
  assert.equal(await jump, "disposed");
  assert.equal(await pager.step(1), "disposed");
  assert.deepEqual(steps, [1, -1, "jump"]);
});

test("extreme releases never leave the three mounted pages or coast through center", () => {
  const element = track();
  const pager = attachPagerMotion(element, { onStep() {} });
  for (const [travel, direction, speed] of [[.99, 1, 100], [-.99, -1, -100], [.99, 0, 100], [-.99, 0, -100]]) {
    pager.reset();
    pager.onDrag(travel);
    pager.onRelease(direction, speed);
    const side = Math.sign(direction - travel);
    for (const frame of element.effect.frames) {
      const offset = side * parseFloat(frame.translate);
      assert.ok(offset >= 0 && offset <= 100);
    }
  }
  pager.dispose();
});
