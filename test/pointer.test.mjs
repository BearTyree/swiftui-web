import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { attachDragGesture } from "../dist/pointer.js";

class Surface extends EventTarget {
  style = Object.freeze({ touchAction: "pan-y pinch-zoom" });
  captured;

  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture(id) {
    assert.equal(this.captured, id);
    this.captured = undefined;
    this.send("lostpointercapture", { pointerId: id });
  }

  send(type, { timeStamp = 1000, target, ...fields } = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, isPrimary: true, button: 0, clientX: 0, clientY: 0, ...fields,
    });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    if (target) Object.defineProperty(event, "target", { value: target });
    this.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
    return event;
  }
}

test("only one primary pointer drives a drag in client coordinates and seconds", () => {
  const surface = new Surface();
  const changes = [];
  const ends = [];
  const detach = attachDragGesture(surface, {
    minimumDistance: 5,
    onChanged: (value, event) => changes.push({ value, event }),
    onEnded: value => ends.push(value),
    onCancelled: () => assert.fail("normal release should not cancel"),
  });
  surface.send("pointerdown", { button: 2 });
  surface.send("pointerdown", { isPrimary: false });
  assert.equal(surface.captured, undefined);
  surface.send("pointerdown", { clientX: 5, clientY: 10 });
  surface.send("pointerdown", { pointerId: 2 });
  surface.send("pointermove", { pointerId: 2, clientX: 90 });
  surface.send("pointercancel", { pointerId: 2 });
  surface.send("pointerup", { pointerId: 2 });
  assert.equal(surface.captured, 1);
  const move = surface.send("pointermove", { clientX: 15, clientY: 8, timeStamp: 1020 });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].event, move);
  assert.equal(changes[0].value.time, 1.02);
  assert.deepEqual(changes[0].value.translation, { x: 10, y: -2 });
  surface.send("pointerup", { clientX: 22, clientY: 7, timeStamp: 1030 });
  assert.equal(surface.captured, undefined);
  assert.equal(ends.length, 1);
  assert.deepEqual(ends[0].location, { x: 22, y: 7 });
  detach();
});

test("taps stay with the nested control and a recognized drag transfers capture to the host", () => {
  const host = new Surface();
  const button = new Surface();
  const calls = [];
  const detach = attachDragGesture(host, {
    onTap: () => calls.push("tap"),
    onChanged: () => calls.push("changed"),
    onEnded: () => calls.push("ended"),
    onCancelled: () => calls.push("cancelled"),
  });
  host.send("pointerdown", { target: button });
  assert.equal(button.captured, 1);
  assert.equal(host.captured, undefined);
  host.send("pointermove", { target: button, clientX: 3 });
  assert.equal(button.captured, 1);
  host.send("pointerup", { target: button, clientX: 3 });
  assert.equal(button.captured, undefined);
  assert.deepEqual(calls, ["tap"]);

  host.send("pointerdown", { target: button });
  host.send("pointermove", { target: button, clientX: 12 });
  assert.equal(host.captured, 1);
  // The browser releases the previous owner on transfer and bubbles its event.
  button.captured = undefined;
  host.send("lostpointercapture", { target: button });
  host.send("pointerup", { clientX: 14 });
  assert.deepEqual(calls, ["tap", "changed", "ended"]);
  assert.equal(host.captured, undefined);

  host.send("pointerdown", { target: button });
  button.captured = undefined;
  host.send("lostpointercapture", { target: button });
  host.send("pointerup");
  assert.deepEqual(calls, ["tap", "changed", "ended", "cancelled"]);
  detach();
});

test("coalesced samples can cross the threshold and return before a single callback", () => {
  const surface = new Surface();
  const changes = [];
  const detach = attachDragGesture(surface, {
    minimumDistance: 10,
    onChanged: value => changes.push(value.location.x),
  });
  surface.send("pointerdown");
  surface.send("pointermove", {
    clientX: 3, timeStamp: 1020,
    getCoalescedEvents: () => [
      { clientX: 15, clientY: 0, timeStamp: 1010 },
      { clientX: 3, clientY: 0, timeStamp: 1020 },
    ],
  });
  surface.send("pointermove", { clientX: 6, timeStamp: 1030, getCoalescedEvents: () => [] });
  assert.deepEqual(changes, [3, 6]);
  detach();
});

test("a removed control cancels once and releases its temporary document listeners", () => {
  const host = new Surface(), button = new Surface(), doc = new Surface();
  host.ownerDocument = doc;
  const calls = [];
  const detach = attachDragGesture(host, {
    onTap: () => calls.push("tap"),
    onCancelled: event => calls.push(event?.type ?? "missing"),
  });
  const events = ["pointerup", "pointercancel", "lostpointercapture"];
  function listeners(count) {
    for (const type of events) assert.equal(getEventListeners(doc, type).length, count);
  }
  listeners(0);
  for (const type of events) {
    button.isConnected = true;
    host.send("pointerdown", { target: button });
    listeners(1);
    button.isConnected = false;
    doc.send(type, { pointerId: 2 });
    listeners(1);
    doc.send(type);
    listeners(0);
    host.send("pointerup");
    host.send("pointerdown");
    listeners(0);
    host.send("pointerup");
    assert.deepEqual(calls.splice(0), [type, "tap"]);
  }
  // Some engines may drop all the final events, for instance across windows.
  button.isConnected = true;
  host.send("pointerdown", { target: button });
  button.isConnected = false;
  host.send("pointerdown", { pointerId: 2 });
  host.send("pointerup", { pointerId: 2 });
  assert.deepEqual(calls, ["missing", "tap"]);
  listeners(0);

  button.isConnected = true;
  host.send("pointerdown", { target: button });
  detach();
  listeners(0);
});

test("taps and axis rejection both release capture for the next sequence", () => {
  const surface = new Surface();
  const calls = [];
  const detach = attachDragGesture(surface, {
    axis: "horizontal", minimumDistance: 5,
    onTap: (value, event) => calls.push([event.type, value.location.x]),
    onCancelled: event => calls.push([event.type]),
    onEnded: () => assert.fail("neither sequence should end as a drag"),
  });
  surface.send("pointerdown");
  surface.send("pointermove", { clientY: 12, timeStamp: 1010 });
  assert.equal(surface.captured, undefined);
  surface.send("pointerup", { clientY: 12, timeStamp: 1020 });
  surface.send("pointerdown", { timeStamp: 1030 });
  surface.send("pointerup", { clientX: 1, timeStamp: 1040 });
  assert.equal(surface.captured, undefined);
  assert.deepEqual(calls, [["pointermove"], ["pointerup", 1]]);
  detach();
});

test("cancellation, capture loss and disposal each cancel once and ignore stale ends", () => {
  const surface = new Surface();
  const calls = [];
  const detach = attachDragGesture(surface, {
    minimumDistance: 0,
    onChanged: () => calls.push("changed"),
    onCancelled: event => calls.push(event?.type ?? "dispose"),
    onEnded: () => calls.push("ended"),
  });
  surface.send("pointerdown");
  surface.send("pointercancel");
  surface.send("pointerup");
  surface.send("pointerdown");
  surface.releasePointerCapture(1);
  surface.send("pointerup");
  surface.send("pointerdown");
  detach();
  detach();
  surface.send("pointerup");
  surface.send("pointerdown");
  assert.equal(surface.captured, undefined);
  assert.deepEqual(calls, ["changed", "pointercancel", "changed", "lostpointercapture", "changed", "dispose"]);
});

test("a capture failure leaves the adapter ready for a fresh pointer", () => {
  const surface = new Surface();
  const starts = [];
  const detach = attachDragGesture(surface, {
    minimumDistance: 0, onChanged: (_, event) => starts.push(event.pointerId),
  });
  surface.setPointerCapture = () => { throw new DOMException("No active pointer", "NotFoundError"); };
  surface.send("pointerdown");
  delete surface.setPointerCapture;
  surface.send("pointerdown", { pointerId: 2 });
  assert.deepEqual(starts, [2]);
  detach();
});
