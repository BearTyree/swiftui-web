import assert from "node:assert/strict";
import test from "node:test";
import { attachSheet } from "../dist/sheet.js";
import { attachMotion } from "../dist/motion.js";

class Layer extends EventTarget {
  ownerDocument = { defaultView: null };
  offsetHeight = 400;
  styles = new Map();
  style = {
    getPropertyValue: name => this.styles.get(name) ?? "",
    getPropertyPriority: () => "",
    setProperty: (name, value) => this.styles.set(name, value),
  };
  animate(frames, { duration }) {
    this.effect = { frames, duration, currentTime: 0, cancel() { this.cancelled = true; } };
    return this.effect;
  }
  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture() { this.captured = undefined; }
  pointer(type, time, clientY) {
    const event = Object.assign(new Event("pointer" + type), {
      isPrimary: true, pointerId: 9, button: 0, clientX: 20, clientY,
    });
    Object.defineProperty(event, "timeStamp", { value: time });
    this.dispatchEvent(event);
  }
}

function setup(animated = false) {
  const panel = new Layer(), handle = new Layer(), backdrop = new Layer();
  const dialog = Object.assign(new EventTarget(), {
    open: false,
    showModal() { assert.equal(this.open, false); this.open = true; },
    close() { assert.ok(this.open); this.open = false; },
  });
  if (!animated) panel.animate = backdrop.animate = undefined;
  const calls = [];
  const sheet = attachSheet(dialog, { panel, handle, backdrop, onDismiss: () => calls.push("closed") });
  function finish() {
    panel.effect.onfinish?.();
    backdrop.effect.onfinish?.();
  }
  return { panel, handle, backdrop, dialog, sheet, calls, finish };
}

test("reversals preserve the rendered position and superseded dismissals cannot close the dialog", async () => {
  const { panel, backdrop, dialog, calls, sheet, finish } = setup(true);
  const open = sheet.present();
  assert.equal(sheet.present(), open);
  panel.effect.currentTime = backdrop.effect.currentTime = 80;
  const close = sheet.dismiss();
  assert.equal(sheet.isPresented, false);
  assert.equal(close, sheet.dismiss());
  assert.equal(dialog.open, true);
  const { translate } = panel.effect.frames[0];
  const start = parseFloat(translate.split(" ")[1]);
  assert.ok(start > 0 && start < 400);
  assert.ok(Math.abs(Number(backdrop.effect.frames[0].opacity) - (1 - start / 400)) < 1e-10);
  const stale = panel.effect.onfinish;
  panel.effect.currentTime = backdrop.effect.currentTime = 45;
  const reopen = sheet.present();
  stale();
  finish();
  await Promise.all([open, close, reopen]);
  assert.equal(dialog.open, true);
  assert.equal(sheet.isPresented, true);
  assert.deepEqual(calls, []);
  const final = sheet.dismiss();
  finish();
  await final;
  assert.equal(dialog.open, false);
  assert.deepEqual(calls, ["closed"]);
  sheet.dispose();
});

test("drag follows the panel, cancellation returns and a short downward flick dismisses", async () => {
  const { sheet, panel, backdrop, handle, dialog, calls } = setup();
  await sheet.present();
  handle.pointer("down", 0, 20);
  handle.pointer("move", 50, 120);
  assert.equal(panel.styles.get("translate"), "0px 100px");
  assert.equal(backdrop.styles.get("opacity"), "0.75");
  handle.pointer("cancel", 60, 120);
  await sheet.present();
  assert.equal(panel.styles.get("translate"), "0px 0px");
  assert.ok(dialog.open);
  handle.pointer("down", 100, 20);
  handle.pointer("move", 130, 65);
  handle.pointer("up", 140, 80);
  assert.equal(sheet.isPresented, false);
  await sheet.dismiss();
  assert.equal(handle.captured, undefined);
  assert.deepEqual(calls, ["closed"]);
});

test("Escape, backdrop and native close each dismiss once, ignoring stale events", async () => {
  const { dialog, sheet, backdrop, calls } = setup();
  await sheet.present();
  const cancel = new Event("cancel", { cancelable: true });
  dialog.dispatchEvent(cancel);
  assert.ok(cancel.defaultPrevented);
  await sheet.dismiss();
  await sheet.present();
  dialog.dispatchEvent(new Event("close"));
  assert.ok(sheet.isPresented);
  backdrop.dispatchEvent(new Event("click"));
  await sheet.dismiss();
  await sheet.present();
  dialog.close();
  dialog.dispatchEvent(new Event("close"));
  assert.equal(sheet.isPresented, false);
  assert.equal(calls.length, 3);
  sheet.dispose();
});

test("disposal during a drag releases capture, cancels playback and restores styles", async () => {
  const { sheet, handle, panel, backdrop, dialog, calls } = setup(true);
  const open = sheet.present();
  panel.effect.currentTime = backdrop.effect.currentTime = 72;
  handle.pointer("down", 0, 10);
  assert.ok(panel.effect.cancelled);
  assert.ok(backdrop.effect.cancelled);
  sheet.dispose();
  sheet.dispose();
  await open;
  await sheet.present();
  assert.equal(handle.captured, undefined);
  assert.equal(dialog.open, false);
  assert.equal(panel.styles.get("translate"), "");
  assert.equal(backdrop.styles.get("opacity"), "");
  assert.deepEqual(calls, []);
});

test("a busy backdrop leaves the panel available for a later attachment", () => {
  const panel = new Layer(), handle = new Layer(), backdrop = new Layer();
  const dialog = Object.assign(new EventTarget(), { open: false });
  const owner = attachMotion(backdrop, { property: "opacity", initialValue: 0 });
  const bind = () => attachSheet(dialog, { panel, handle, backdrop });
  assert.throws(bind, /opacity/);
  assert.equal(panel.styles.get("translate"), "");
  owner.dispose();
  bind().dispose();
});
