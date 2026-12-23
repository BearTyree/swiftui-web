import assert from "node:assert/strict";
import test from "node:test";
import { attachSheet } from "../dist/sheet.js";
import { attachMotion } from "../dist/motion.js";

class Layer extends EventTarget {
  ownerDocument = { defaultView: null };
  styles = new Map();
  style = {
    getPropertyValue: name => this.styles.get(name) ?? "",
    getPropertyPriority: () => "",
    setProperty: (name, value) => this.styles.set(name, value),
  };
  setPointerCapture(id) { this.captured = id; }
  hasPointerCapture(id) { return this.captured === id; }
  releasePointerCapture() { this.captured = undefined; }
  pointer(type, time, clientY) {
    const event = Object.assign(new Event("pointer" + type), {
      isPrimary: true, pointerId: 1, button: 0, clientX: 80, clientY,
    });
    Object.defineProperty(event, "timeStamp", { value: time });
    this.dispatchEvent(event);
  }
}

function setup(options = {}) {
  const panel = new Layer(), handle = new Layer(), backdrop = new Layer();
  const dialog = Object.assign(new EventTarget(), {
    clientHeight: 800, open: false,
    showModal() { this.open = true; },
    close() { this.open = false; },
  });
  const calls = [];
  panel.styles.set("height", "65vh");
  const sheet = attachSheet(dialog, {
    panel, handle, backdrop, presentationDetents: ["medium", { height: 120 }, "large", { fraction: 0.75 }],
    onDetentChange: d => calls.push(d), ...options,
  });
  return { panel, handle, backdrop, dialog, sheet, calls };
}

test("detents resolve by value, honor dialog bounds, and persist the target while closed", async () => {
  const { sheet, panel, dialog, calls } = setup({ initialDetent: { height: 120 } });
  await sheet.present();
  assert.equal(panel.styles.get("height"), "120px");
  await sheet.selectDetent({ fraction: 0.75 });
  await sheet.selectDetent({ fraction: 0.75 });
  assert.equal(panel.styles.get("height"), "600px");
  await sheet.dismiss();
  await sheet.selectDetent({ height: 120 });
  assert.equal(dialog.open, false);
  dialog.clientHeight = 100;
  await sheet.present();
  assert.equal(panel.styles.get("height"), "100px");
  assert.deepEqual(calls, [{ fraction: 0.75 }, { height: 120 }]);
  assert.throws(() => sheet.selectDetent({ height: 121 }), /supplied/);
  sheet.dispose();
  assert.equal(panel.styles.get("height"), "65vh");
});

test("sizing rejects invalid input up front and releases both channels after a conflict", () => {
  for (const presentationDetents of [[], ["small"], [null], [{ height: NaN }], [{ height: 0 }],
    [{ fraction: -1 }], [{ fraction: 1.1 }], [{ fraction: 0.4, height: 25 }]]) {
    assert.throws(() => setup({ presentationDetents }), /fraction|detent/);
  }
  const panel = new Layer(), handle = new Layer(), backdrop = new Layer();
  const dialog = Object.assign(new EventTarget(), { open: false });
  const taken = attachMotion(panel, { property: "height", initialValue: 100 });
  const bind = () => attachSheet(dialog, { panel, handle, backdrop, presentationDetents: ["medium"] });
  assert.throws(bind, /height/);
  assert.equal(panel.styles.get("translate"), "");
  assert.equal(backdrop.styles.get("opacity"), "");
  taken.dispose();
  bind().dispose();
});

test("cancel returns to the last detent, slow drags snap and quick drags project velocity", async () => {
  const { sheet, handle, panel, backdrop, calls } = setup();
  await sheet.present();
  handle.pointer("down", 0, 400);
  handle.pointer("move", 50, 160);
  assert.equal(panel.styles.get("height"), "640px");
  handle.pointer("cancel", 60, 160);
  assert.equal(panel.styles.get("height"), "400px");
  handle.pointer("down", 100, 400);
  handle.pointer("move", 250, 180);
  handle.pointer("up", 450, 180);
  assert.deepEqual(sheet.selectedDetent, { fraction: 0.75 });
  handle.pointer("down", 500, 200);
  handle.pointer("move", 525, 165);
  handle.pointer("up", 535, 165);
  assert.equal(sheet.selectedDetent, "large");
  handle.pointer("down", 600, 0);
  handle.pointer("move", 650, 740);
  assert.equal(panel.styles.get("height"), "120px");
  assert.equal(panel.styles.get("translate"), "0px 60px");
  assert.equal(backdrop.styles.get("opacity"), "0.5");
  handle.pointer("up", 900, 740);
  await sheet.dismiss();
  assert.equal(sheet.isPresented, false);
  assert.deepEqual(calls, [{ fraction: 0.75 }, "large"]);
  sheet.dispose();
});
