import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { attachButtonStyle } from "../dist/button.js";

function fixture() {
  const media = Object.assign(new EventTarget(), { matches: false });
  const view = Object.assign(new EventTarget(), { matchMedia: () => media });
  const doc = Object.assign(new EventTarget(), { defaultView: view });
  const el = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    matches(selector) { return selector === "a[href]" ? this.link : this.disabled; },
    closest() { return this.inert; },
    style: {
      value: "0.99", priority: "important",
      getPropertyValue: () => el.style.value,
      getPropertyPriority: () => el.style.priority,
      setProperty(name, value, priority = "") {
        assert.equal(name, "scale");
        Object.assign(this, { value, priority });
      },
    },
  });
  function send(target, type, changes = {}) {
    const defaults = type.startsWith("key") ? { key: "Enter" }
      : { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 };
    const event = Object.assign(new Event(type, { cancelable: true }), defaults, changes);
    target.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  }
  return { el, doc, view, media, send };
}

test("a press tracks only the primary pointer and never consumes activation", async () => {
  const { el, doc, send } = fixture();
  const detach = attachButtonStyle(el, { pressedScale: 0.9 });
  for (const change of [{ button: 1 }, { isPrimary: false }, { ctrlKey: true }]) send(el, "pointerdown", change);
  assert.equal(el.style.value, "0.99");
  send(el, "pointerdown");
  send(doc, "pointerup", { pointerId: 2 });
  send(doc, "pointermove", { clientX: 18 });
  assert.equal(el.style.value, "0.9");
  send(doc, "pointerup");
  await Promise.resolve();
  assert.equal(el.style.value, "0.99");
  assert.equal(el.style.priority, "important");
  assert.equal(getEventListeners(doc, "pointermove").length, 0);
  detach();
});

test("scrolling, leaving the hit area, losing focus or losing contact cancel the press", async () => {
  const { el, doc, view, send } = fixture();
  const detach = attachButtonStyle(el);
  for (const [target, event] of [
    [doc, "scroll"], [el, "pointerleave"], [el, "lostpointercapture"], [doc, "pointercancel"],
    [doc, "pointermove"], [view, "blur"], [el, "blur"],
  ]) {
    send(el, "pointerdown");
    assert.equal(el.style.value, "0.96");
    send(target, event, { clientY: 21 });
    await Promise.resolve();
    assert.equal(el.style.value, "0.99", event);
    assert.equal(getEventListeners(doc, "pointerup").length, 0);
  }
  detach();
});

test("button activation keys provide feedback while Space still scrolls from a link", async () => {
  const { el, send } = fixture();
  const detach = attachButtonStyle(el);
  for (const key of ["Enter", " "]) {
    send(el, "keydown", { key });
    send(el, "keyup", { key: "ArrowLeft" });
    assert.equal(el.style.value, "0.96");
    send(el, "keyup", { key });
    await Promise.resolve();
  }
  el.link = true;
  send(el, "keydown", { key: " " });
  send(el, "keydown", { repeat: true });
  assert.equal(el.style.value, "0.99");
  send(el, "keydown");
  assert.equal(el.style.value, "0.96");
  detach();
  detach();
  send(el, "keydown");
  assert.equal(el.style.value, "0.99");
});

test("disabled controls and reduced motion never scale, even when preferences change", () => {
  const { el, media, send } = fixture();
  for (const pressedScale of [0, -1, Infinity, NaN]) {
    assert.throws(() => attachButtonStyle(el, { pressedScale }), RangeError);
  }
  const detach = attachButtonStyle(el);
  for (const flag of ["disabled", "inert"]) {
    el[flag] = true;
    send(el, "pointerdown");
    assert.equal(el.style.value, "0.99");
    el[flag] = false;
  }
  send(el, "pointerdown");
  assert.equal(el.style.value, "0.96");
  media.matches = true;
  send(media, "change");
  send(el, "keydown");
  assert.equal(el.style.value, "0.99");
  assert.equal(getEventListeners(media, "change").length, 0);
  detach();
});

test("a tap before the first frame still gives feedback and can be interrupted", async () => {
  const { el, doc, send } = fixture();
  const effects = [];
  el.animate = frames => {
    const effect = { frames, currentTime: null, cancel() {} };
    effects.push(effect);
    return effect;
  };
  const detach = attachButtonStyle(el);
  send(el, "pointerdown");
  send(doc, "pointerup");
  const release = effects.at(-1);
  assert.ok(release.frames.some(({ scale }) => Number(scale) < 0.99));
  assert.equal(release.frames.at(-1).scale, "1");
  release.currentTime = 35;
  send(el, "pointerdown");
  await Promise.resolve();
  assert.ok(Number(effects.at(-1).frames[0].scale) < 0.99);
  assert.equal(el.style.value, "0.96");
  detach();
  assert.equal(el.style.value, "0.99");
  assert.equal(getEventListeners(doc, "pointermove").length, 0);
});
