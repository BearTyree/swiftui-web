import { strict as assert } from "node:assert";
import { getEventListeners } from "node:events";
import test from "node:test";
import { attachMatchedPresentation } from "../dist/expansion.js";

class Element extends EventTarget {
  constructor(ownerDocument, left, top, size) {
    super();
    Object.assign(this, { ownerDocument, left, top, height: size, width: size, isConnected: true });
    const values = new Map();
    this.style = {
      getPropertyValue: k => values.get(k)?.value ?? "",
      getPropertyPriority: k => values.get(k)?.priority ?? "",
      setProperty: (k, value, priority = "") => values.set(k, { value, priority }),
    };
  }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { return this === node || this.child === node; }
  getBoundingClientRect() { return this; }
  matches() { return false; }
  hasAttribute() { return false; }
  setPointerCapture(id) { this.pointer = id; }
  releasePointerCapture(id) { if (this.pointer === id) this.pointer = undefined; }
  hasPointerCapture(id) { return this.pointer === id; }
}

function mount() {
  const doc = new EventTarget();
  doc.defaultView = new EventTarget();
  doc.activeElement = doc.body = {};
  const dialog = new Element(doc, 0, 0, 800);
  const destination = new Element(doc, 50, 130, 300);
  const trigger = new Element(doc, 16, 630, 100);
  const source = new Element(doc, 24, 640, 48);
  source.style.setProperty("opacity", ".8", "important");
  trigger.child = source;
  dialog.child = destination;
  dialog.clientHeight = 800;
  dialog.open = false;
  dialog.showModal = () => { dialog.open = true; dialog.focus(); };
  dialog.close = () => { dialog.open = false; doc.activeElement = doc.body; dialog.dispatchEvent(new Event("close")); };
  const progress = [], swipes = [];
  const binding = attachMatchedPresentation(dialog, {
    trigger, destination, source, sourceRadius: 8, radius: 16,
    onProgress: p => progress.push(p), paging: {
      onDrag: p => assert.ok(Math.abs(p) <= 1),
      onRelease: direction => swipes.push(direction),
    },
  });
  let time = 0;
  function pointer(type, target, x = 0, y = 0, elapsed = 120, pointerType = "mouse") {
    const host = target === source ? trigger : dialog;
    const event = Object.assign(new Event("pointer" + type), {
      clientX: x, clientY: y, button: 0, pointerId: 1, pointerType,
      isPrimary: true, composedPath: () => [target, host, doc],
    });
    Object.defineProperty(event, "timeStamp", { value: time += elapsed });
    doc.dispatchEvent(event);
    if (type === "down") host.dispatchEvent(event);
  }
  return { binding, dialog, destination, doc, source, trigger, progress, swipes, pointer };
}

test("the modal owns the cover until completion and restores focus, opacity and subscriptions", async () => {
  const { binding, dialog, destination, doc, source, trigger, progress } = mount();
  trigger.dispatchEvent(new Event("click"));
  await binding.present();
  assert.equal(binding.isPresented, true);
  assert.equal(dialog.open, true);
  assert.equal(source.style.getPropertyValue("opacity"), "0");
  assert.equal(destination.style.getPropertyValue("transform"), "none");
  const event = new Event("cancel", { cancelable: true });
  dialog.dispatchEvent(event);
  assert.ok(event.defaultPrevented);
  await binding.dismiss();
  assert.deepEqual(progress, [0, 1, 0]);
  assert.equal(source.style.getPropertyValue("opacity"), ".8");
  assert.equal(source.style.getPropertyPriority("opacity"), "important");
  assert.equal(doc.activeElement, trigger);
  assert.equal(getEventListeners(doc.defaultView, "resize").length, 0);
  await binding.present();
  dialog.close();
  assert.equal(binding.isPresented, false);
  assert.equal(progress.at(-1), 0);
  binding.dispose();
  assert.equal(destination.style.getPropertyValue("transform"), "");
  for (const el of [trigger, dialog]) assert.equal(getEventListeners(el, "pointerdown").length, 0);
  trigger.dispatchEvent(new Event("click"));
  assert.equal(dialog.open, false);
});

test("cover paging uses the standalone hold, flick and reversal thresholds for every pointer", async () => {
  for (const type of ["mouse", "pen", "touch"]) {
    const { binding, destination, pointer, swipes } = mount();
    await binding.present();
    const pan = (kind, x = 0, elapsed) => pointer(kind, destination, x, 0, elapsed, type);
    for (const width of [400, 300]) {
      destination.width = width;
      pan("down");
      pan("move", -75, 80);
      destination.width = 700 - width;
      pan("up", -75, 420);
    }
    destination.width = 400;
    pan("down");
    pan("up", -40, 120); // 93 projected pixels with the shared 160 ms projection.
    pan("down");
    pan("up", 45, 40);
    pan("down");
    pan("move", -250, 80);
    pan("up", -25, 20);
    assert.deepEqual(swipes, [0, 1, 0, -1, 0]);
    binding.dispose();
  }
});

test("cover pointer capture takes over a partial wheel preview and cancels it only once", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { binding, destination, pointer, swipes } = mount();
  await binding.present();
  function wheel(deltaX) {
    return !destination.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), {
      deltaX, deltaY: 0, deltaMode: 0,
    }));
  }
  assert.equal(wheel(10), true);
  pointer("down", destination);
  pointer("move", destination, -120);
  assert.equal(wheel(-150), false);
  assert.deepEqual(swipes, [0]);
  pointer("up", destination, -120);
  assert.deepEqual(swipes, [0, 1]);
  assert.equal(wheel(-140), true);
  assert.equal(wheel(-120), true);
  t.mock.timers.tick(180);
  assert.deepEqual(swipes, [0, 1, -1]);
  wheel(10);
  await binding.dismiss();
  assert.deepEqual(swipes, [0, 1, -1, 0]);
  t.mock.timers.tick(180);
  assert.equal(swipes.length, 4);
  binding.dispose();
});

test("axis-locked drags, cancellation, resize, release and disposal while dragging", async () => {
  const { pointer, dialog, destination, doc, source, binding, progress, swipes } = mount();
  pointer("down", source);
  pointer("move", source, 0, -90);
  assert.ok(dialog.open && progress.at(-1) > 0 && progress.at(-1) < 0.5);
  const initial = destination.style.getPropertyValue("transform");
  source.left += 20;
  doc.defaultView.dispatchEvent(new Event("resize"));
  assert.notEqual(destination.style.getPropertyValue("transform"), initial);
  pointer("cancel", source);
  await Promise.resolve();
  assert.equal(dialog.open, false);
  pointer("down", source);
  pointer("up", source, 0, -300);
  assert.equal(progress.at(-1), 1);
  for (const x of [-125, 125, -11]) {
    pointer("down", destination);
    pointer("move", destination, x, 0);
    pointer("up", destination, x, 350);
  }
  assert.deepEqual(swipes, [1, -1, 0]);
  assert.equal(binding.isPresented, true);
  pointer("down", destination);
  pointer("move", destination, 0, 270);
  pointer("cancel", destination);
  assert.equal(progress.at(-1), 1);
  pointer("down", destination);
  pointer("up", destination, 0, 230);
  await Promise.resolve();
  assert.equal(dialog.open, false);
  pointer("down", source);
  pointer("move", source, 0, -55);
  binding.dispose();
  assert.equal(dialog.open, false);
  assert.equal(progress.at(-1), 0);
  assert.equal(getEventListeners(doc, "pointermove").length, 0);
});

test("retargeting during a spring invalidates the stale dismissal", async t => {
  const frames = new Map();
  let id = 0;
  globalThis.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => { delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; });
  const advance = ms => {
    for (const [key, frame] of [...frames]) if (frames.delete(key)) frame(performance.now() + ms);
  };
  const { binding, dialog, progress } = mount();
  const opening = binding.present();
  advance(80);
  assert.ok(progress.at(-1) > 0 && progress.at(-1) < 1);
  const dismissal = binding.dismiss();
  advance(100);
  const reversal = binding.present();
  assert.equal(frames.size, 1);
  advance(3000);
  await Promise.all([opening, dismissal, reversal]);
  assert.equal(dialog.open, true);
  assert.equal(progress.at(-1), 1);
  binding.dispose();
  assert.equal(frames.size, 0);
});
