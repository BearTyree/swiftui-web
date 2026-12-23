import test from "node:test";
import assert from "node:assert/strict";
import { attachGeometryReader, attachSafeArea } from "../dist/geometry-reader.js";

function setup() {
  const frames = new Map(), probes = new Set(), observers = new Set();
  const visualViewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
  const element = { direction: "ltr" };
  const frame = { x: 2.5, y: 10, width: 392, height: 790 };
  const view = Object.assign(new EventTarget(), {
    innerWidth: 400, innerHeight: 800, visualViewport,
    getComputedStyle(node) {
      return node === element ? node : {
        paddingTop: "44px", paddingLeft: "12px", paddingBottom: "34px", paddingRight: "16px",
      };
    },
    requestAnimationFrame(fn) { frames.set(0, fn); return 0; },
    cancelAnimationFrame(id) { frames.delete(id); },
    ResizeObserver: class {
      constructor(fn) { this.fn = fn; }
      observe() { observers.add(this.fn); }
      disconnect() { observers.delete(this.fn); }
    },
  });
  const doc = {
    defaultView: view,
    body: { append(node) { probes.add(node); } },
    createElement() { return { setAttribute() {}, style: {}, remove() { probes.delete(this); } }; },
  };
  const styles = new Map([["--ui-safe-top", ["2px", "important"]]]);
  const style = {
    getPropertyValue(k) { return styles.get(k)?.[0] ?? ""; },
    getPropertyPriority(k) { return styles.get(k)?.[1] ?? ""; },
    setProperty(k, v, p = "") { if (v) styles.set(k, [v, p]); else styles.delete(k); },
  };
  Object.assign(element, { style, ownerDocument: doc, getBoundingClientRect: () => ({ ...frame }) });
  function flush() {
    for (const fn of frames.values()) fn();
    frames.clear();
  }
  return { frame, element, styles, view, visualViewport, probes, observers, frames, flush };
}

test("local insets track physical overlap and follow logical direction", () => {
  const { frame, element, view, visualViewport, frames, flush, observers } = setup();
  const changes = [];
  const reader = attachGeometryReader(element, p => changes.push(p));
  assert.deepEqual(changes[0].size, { width: 392, height: 790 });
  assert.deepEqual(changes[0].safeAreaInsets, { top: 34, leading: 9.5, bottom: 34, trailing: 10.5 });
  element.direction = "rtl";
  reader.refresh();
  assert.equal(changes[1].safeAreaInsets.leading, 10.5);
  reader.refresh();
  assert.equal(changes.length, 2);
  frame.y = -200;
  frame.x = 50;
  frame.width = 300;
  visualViewport.height = 480;
  visualViewport.offsetTop = 60;
  for (const fn of observers) fn();
  visualViewport.dispatchEvent(new Event("resize"));
  view.dispatchEvent(new Event("scroll"));
  assert.equal(changes.length, 2);
  flush();
  assert.deepEqual(changes[2].safeAreaInsets, { top: 44, leading: 0, bottom: 0, trailing: 0 });
  assert.equal(changes[2].bottomObstruction, 260);
  assert.equal(changes[0].frame.y, 10);
  view.dispatchEvent(new Event("resize"));
  assert.equal(frames.size, 1);
  reader.dispose();
  reader.refresh();
  assert.equal(frames.size, 0);
  assert.equal(observers.size, 0);
  view.dispatchEvent(new Event("scroll"));
  visualViewport.dispatchEvent(new Event("resize"));
  assert.equal(frames.size, 0);
});

test("readers share and release a document probe, including failed initialization", () => {
  const { element, probes, observers } = setup();
  const a = attachGeometryReader(element, () => {});
  const b = attachGeometryReader(element, () => {});
  assert.equal(probes.size, 1);
  a.dispose();
  a.dispose();
  assert.equal(probes.size, 1);
  b.dispose();
  assert.equal(probes.size, 0);
  assert.throws(() => attachGeometryReader(element, () => { throw new Error("callback"); }), /callback/);
  assert.equal(probes.size, 0);
  assert.equal(observers.size, 0);
});

test("viewport CSS respects scroll offsets, ignores pinch and restores previous styles", () => {
  const { element, visualViewport, styles } = setup();
  const dispose = attachSafeArea(element);
  assert.equal(element.style.getPropertyValue("--ui-safe-top"), "env(safe-area-inset-top, 0px)");
  const obstruction = () => element.style.getPropertyValue("--ui-bottom-obstruction");
  assert.equal(obstruction(), "0px");
  visualViewport.height = 420;
  visualViewport.dispatchEvent(new Event("resize"));
  assert.equal(obstruction(), "380px");
  visualViewport.offsetTop = 30;
  visualViewport.dispatchEvent(new Event("scroll"));
  assert.equal(obstruction(), "350px");
  visualViewport.scale = 1.5;
  visualViewport.dispatchEvent(new Event("resize"));
  assert.equal(obstruction(), "0px");
  dispose();
  dispose();
  visualViewport.scale = 1;
  visualViewport.dispatchEvent(new Event("scroll"));
  assert.deepEqual([...styles], [["--ui-safe-top", ["2px", "important"]]]);
});

test("detached documents need no window or global browser state", () => {
  const { element } = setup();
  element.ownerDocument.defaultView = null;
  const changes = [];
  const reader = attachGeometryReader(element, p => changes.push(p));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].bottomObstruction, 0);
  assert.equal(changes[0].safeAreaInsets.bottom, 0);
  reader.dispose();
});
