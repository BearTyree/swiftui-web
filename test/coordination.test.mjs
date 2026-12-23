import assert from "node:assert/strict";
import test from "node:test";
import { getEventListeners } from "node:events";
import { attachGestureCoordinator } from "../dist/coordination.js";

class Target extends EventTarget {
  captured = new Set();
  isConnected = true;
  matches() { return false; }
  hasAttribute(name) { return this[name] !== undefined; }
  getAttribute(name) { return this[name]; }
  hasPointerCapture(id) { return this.captured.has(id); }
  setPointerCapture(id) { this.captured.add(id); }
  releasePointerCapture(id) { assert(this.captured.delete(id)); }
  scrollTo({ top, left }) {
    if (top !== undefined) this.scrollTop = top;
    if (left !== undefined) this.scrollLeft = left;
  }
}

function mount(options = {}) {
  const host = new Target(), doc = new EventTarget(), win = new EventTarget();
  doc.defaultView = win;
  host.ownerDocument = doc;
  win.getComputedStyle = el => ({ direction: el.dir });
  const gestures = attachGestureCoordinator(host, options);
  let time = 0;
  function send(type, changes = {}) {
    const { hit = host, path = hit === host ? [host, doc] : [hit, host, doc], ...fields } = changes;
    const e = Object.assign(new Event(type, { cancelable: true }), {
      pointerType: "touch", button: 0, pointerId: 1, isPrimary: true, detail: 1,
      clientX: 0, clientY: 0, composedPath: () => path, ...fields,
    });
    Object.defineProperty(e, "timeStamp", { value: time += 10 });
    doc.dispatchEvent(e);
    if (path.includes(host)) host.dispatchEvent(e);
    if (type !== "click" && type !== "dragstart") assert(!e.defaultPrevented);
    return e;
  }
  return { gestures, host, doc, win, send };
}

const finger2 = { pointerId: 2, isPrimary: false, clientX: 10 };

test("a pan locks its first direction, retains coalesced velocity and yields ordinary clicks", () => {
  const moves = [], ends = [];
  const { send, host, gestures } = mount({
    onPan: value => moves.push(value), onPanEnd: value => ends.push(value),
  });
  for (const fields of [{ button: 1 }, { ctrlKey: true }, { metaKey: true }, { isPrimary: false }]) {
    send("pointerdown", fields);
    assert.equal(host.captured.size, 0);
  }
  send("pointerdown", { pointerType: "mouse" });
  send("pointermove", { clientX: 5 });
  send("pointerup", { clientX: 5 });
  assert.equal(send("click").defaultPrevented, false);
  send("pointerdown");
  send("pointermove", {
    clientX: 17, clientY: 24,
    getCoalescedEvents() {
      return [
        { clientX: 11, clientY: 5, timeStamp: this.timeStamp - 7 },
        { clientX: 17, clientY: 24, timeStamp: this.timeStamp },
      ];
    },
  });
  assert.equal(moves.length, 1);
  assert.equal(moves[0].axis, "horizontal");
  send("pointerup", { clientX: 17, clientY: 24 });
  assert.equal(ends[0].axis, "horizontal");
  assert.equal(ends[0].velocity.x, moves[0].velocity.x);
  assert(ends[0].velocity.x > 0);
  assert.equal(host.captured.size, 0);
  assert.equal(send("click", { detail: 0 }).defaultPrevented, false);
  assert.equal(send("click").defaultPrevented, true);
  gestures.dispose();
});

test("native descendants, explicit exclusions and orthogonal movement do not activate the pan", () => {
  const { send, host, doc, gestures } = mount({
    axis: "vertical", shouldBegin: e => !e.altKey,
    onPan: () => assert.fail(), onPanEnd: () => assert.fail(), onCancel: () => assert.fail(),
  });
  const child = new Target(), control = new Target();
  for (const selector of ["button", "input", "[data-gesture-ignore]"]) {
    control.matches = list => list.split(",").includes(selector);
    send("pointerdown", { path: [child, control, host, doc] });
    assert.equal(child.captured.size, 0);
  }
  send("pointerdown", { altKey: true });
  assert.equal(host.captured.size, 0);
  send("pointerdown");
  send("pointermove", { clientX: 12, clientY: 3 });
  send("pointermove", { clientX: 12, clientY: 60 });
  send("pointerup", { clientY: 60 });
  assert.equal(getEventListeners(doc, "pointermove").length, 0);
  gestures.dispose();
});

test("pinch supersedes pan and ends exactly once, with scale relative to initial span", () => {
  const calls = [];
  const { send, gestures, host } = mount({
    onPan: () => calls.push("pan"), onPanEnd: () => assert.fail(),
    onCancel: kind => calls.push("cancel " + kind),
    onPinch: ({ scale, center }) => calls.push([scale, center]),
    onPinchEnd: ({ scale }) => calls.push(["end", scale]),
  });
  send("pointerdown");
  send("pointermove", { clientX: -10 });
  send("pointerdown", finger2);
  send("pointermove", { ...finger2, clientX: 30 });
  send("pointerup", { clientX: 0 });
  send("pointerup", finger2);
  assert.deepEqual(calls, [
    "pan", "cancel pan", [1, { x: 0, y: 0 }], [2, { x: 10, y: 0 }], ["end", 1.5],
  ]);
  assert.equal(host.captured.size, 0);
  gestures.dispose();
});

test("another contact cancels unsupported pinch or excess fingers and frees all captures", () => {
  for (const pinch of [false, true]) {
    const calls = [];
    const { send, gestures, host, doc } = mount({
      onPan() {}, onPinch: pinch ? () => {} : undefined, onCancel: kind => calls.push(kind),
    });
    send("pointerdown");
    send("pointermove", { clientX: 12 });
    send("pointerdown", finger2);
    send("pointerdown", { ...finger2, pointerId: 3 });
    assert.equal(host.captured.size, 0);
    assert.equal(getEventListeners(doc, "pointerdown").length, 0);
    assert.deepEqual(calls, pinch ? ["pan", "pinch"] : ["pan"]);
    gestures.dispose();
  }
});

test("a stationary long press fires once, scrolling, drag and cancellation disarm it", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const { send, gestures, doc, win } = mount({
    longPressDuration: 0.4,
    onLongPress: e => calls.push(e.type),
    onCancel: kind => calls.push(kind),
  });
  for (const stop of [
    () => doc.dispatchEvent(new Event("scroll")),
    () => win.dispatchEvent(new Event("blur")),
    () => send("pointermove", { clientX: 20 }),
    () => send("pointercancel"),
    () => send("pointerup"),
    () => gestures.cancel(),
  ]) {
    send("pointerdown");
    t.mock.timers.tick(399);
    stop();
    t.mock.timers.tick(1);
    send("pointerup");
  }
  assert.deepEqual(calls, []);
  send("pointerdown");
  t.mock.timers.tick(400);
  send("pointermove", { clientX: 100 });
  send("pointerup");
  assert.equal(send("click").defaultPrevented, true);
  send("pointerdown");
  t.mock.timers.tick(401);
  gestures.dispose();
  gestures.dispose();
  assert.deepEqual(calls, ["pointerdown", "pointerdown", "longPress"]);
});

test("manual handoff subtracts the child's scroll distance from the same pointer stroke", () => {
  const moves = [];
  const { send, gestures } = mount({
    axis: "vertical", onPan: value => moves.push(value), onPanEnd: value => moves.push(value),
  });
  const hit = Object.assign(new Target(), {
    "data-gesture-scroll": "manual", scrollTop: 50, clientHeight: 100, scrollHeight: 200,
  });
  send("pointerdown", { hit });
  send("pointermove", { clientY: 25 });
  assert.equal(hit.scrollTop, 25);
  assert.equal(moves.length, 0);
  send("pointermove", { clientY: 66 });
  assert.equal(hit.scrollTop, 0);
  send("pointermove", { clientY: 45 });
  send("pointerup", { clientY: 45 });
  assert.deepEqual(moves.map(value => value.translation.y), [16, -5, -5]);
  assert.equal(moves[0].startLocation.y, 50);
  assert.equal(moves[0].predictedEndTranslation.y, moves[0].predictedEndLocation.y - 50);
  assert.equal(hit.scrollTop, 0);
  assert.equal(hit.captured.size, 0);
  gestures.dispose();
});

test("a native scroller keeps ownership unless already at the matching boundary", () => {
  const moves = [];
  const { send, gestures } = mount({ onPan: value => moves.push(value.translation) });
  const hit = Object.assign(new Target(), {
    "data-gesture-scroll": "", scrollTop: 50, clientHeight: 100, scrollHeight: 200,
  });
  for (const [top, y] of [[50, 11], [0, -11], [100, 11], [0, 12], [100, -13]]) {
    hit.scrollTop = top;
    send("pointerdown", { hit });
    send("pointermove", { clientY: y });
    send("pointerup", { clientY: y });
    assert.equal(hit.scrollTop, top);
  }
  assert.deepEqual(moves, [{ x: 0, y: 12 }, { x: 0, y: -13 }]);
  gestures.dispose();
});

test("cancel, owner loss, blur and disposal notify once and detach all session listeners", () => {
  const events = [];
  const { send, host, win, doc, gestures } = mount({
    onPan() {}, onPanEnd: () => assert.fail(), onCancel: kind => events.push(kind),
  });
  for (const cancel of [
    () => send("pointercancel"), () => send("lostpointercapture"),
    () => win.dispatchEvent(new Event("blur")), () => gestures.cancel(), () => gestures.dispose(),
  ]) {
    send("pointerdown");
    send("pointermove", { clientX: 24 });
    send("pointercancel", finger2);
    cancel();
    send("pointerup");
    assert.equal(host.captured.size, 0);
    for (const type of ["pointerdown", "pointermove", "pointerup", "lostpointercapture"]) {
      assert.equal(getEventListeners(doc, type).length, 0);
    }
    assert.equal(getEventListeners(win, "blur").length, 0);
  }
  assert.deepEqual(events, Array(5).fill("pan"));
  assert.equal(getEventListeners(host, "pointerdown").length, 0);
  assert.throws(() => mount({ longPressDuration: -1 }), RangeError);
});

test("zero-threshold pans choose the first moving axis and recover from a lost release", () => {
  const calls = [];
  const { send, gestures } = mount({
    minimumDistance: 0,
    onPan: v => calls.push(v.axis), onCancel: kind => calls.push("cancel " + kind),
  });
  send("pointerdown");
  send("pointerup");
  assert.equal(send("click").defaultPrevented, false);
  send("pointerdown");
  send("pointermove", { clientX: 1 });
  send("pointerdown", { pointerId: 3 });
  send("pointermove", { pointerId: 3, clientY: 1 });
  send("pointerup", { pointerId: 3, clientY: 1 });
  assert.deepEqual(calls, ["horizontal", "cancel pan", "vertical"]);
  gestures.dispose();
});

test("nested coordinators give the first eligible surface one stream without stopping bubbling", () => {
  const calls = [];
  const { host, doc, send, gestures } = mount({ onPan: () => calls.push("inner") });
  const outer = new Target();
  outer.ownerDocument = doc;
  const parent = attachGestureCoordinator(outer, { onPan: () => calls.push("outer") });
  const path = [host, outer, doc];
  outer.dispatchEvent(send("pointerdown", { path }));
  send("pointermove", { clientX: 20 });
  send("pointerup", { clientX: 20 });
  gestures.dispose();
  outer.dispatchEvent(send("pointerdown", { path }));
  send("pointermove", { clientX: 20 });
  send("pointerup", { clientX: 20 });
  parent.dispose();
  assert.deepEqual(calls, ["inner", "outer"]);
});

test("an RTL scroller hands its negative scroll range to a horizontal pan", () => {
  const moves = [];
  const { send, gestures } = mount({ axis: "horizontal", onPan: v => moves.push(v.translation.x) });
  const hit = Object.assign(new Target(), {
    dir: "rtl", "data-gesture-scroll": "manual", scrollLeft: -30, clientWidth: 100, scrollWidth: 200,
  });
  send("pointerdown", { hit });
  send("pointermove", { clientX: 65 });
  assert.equal(hit.scrollLeft, -95);
  send("pointermove", { clientX: 82 });
  send("pointerup", { clientX: 82 });
  assert.equal(hit.scrollLeft, -100);
  assert.deepEqual(moves, [12]);
  gestures.dispose();
});
