import assert from "node:assert/strict";
import test from "node:test";
import {
  ProposedViewSize, attachStack, layoutStack, stackCSS, stackStyle, stackStyleText,
} from "../dist/stacks.js";

test("inline styles use logical axes and serialize without a DOM", () => {
  assert.equal(stackStyle("VStack", { alignment: "leading" }).alignItems, "start");
  assert.equal(stackStyle("VStack", { alignment: "trailing" }).alignItems, "end");
  assert.equal(stackStyle("HStack", { alignment: "lastTextBaseline" }).alignItems, "last baseline");
  assert.equal(stackStyle("HStack", { spacing: 0 }).gap, "0px");
  assert.equal(stackStyle("Spacer", { minLength: 5.5 }).flexBasis, "5.5px");
  assert.equal(stackStyle("Grid", { columns: 3 }).gridTemplateColumns, "repeat(3, minmax(0, 1fr))");
  const overlay = stackStyle("ZStack", { alignment: "bottomLeading" });
  assert.equal(overlay.alignItems, "end");
  assert.equal(overlay.justifyItems, "start");
  const lazy = stackStyleText("LazyVStack", { spacing: undefined, estimatedRowHeight: 52.5 });
  assert.match(lazy, /flex-direction:column/);
  assert.match(lazy, /--ui-row-height:52\.5px/);
  assert.match(stackCSS, /content-visibility: auto/);
  assert.match(stackCSS, /grid-area: 1 \/ 1/);
});

test("invalid inputs are rejected before rendering styles or calculating frames", () => {
  for (const columns of [NaN, 0, 2.5, Infinity, "2;display:none"]) {
    assert.throws(() => stackStyleText("Grid", { columns }), RangeError);
  }
  assert.throws(() => stackStyle("VStack", { spacing: -1 }), RangeError);
  assert.throws(() => stackStyle("ZStack", { alignment: "__proto__" }), RangeError);
  assert.throws(() => stackStyle("LazyVStack", { estimatedRowHeight: Infinity }), RangeError);
  assert.throws(() => layoutStack("HStack", [{ width: 2, height: NaN }]), RangeError);
  assert.throws(() => layoutStack("VStack", [], { width: -5 }), RangeError);
  assert.throws(() => layoutStack("VStack", [{ spacer: true, minLength: -2 }]), RangeError);
  assert.throws(() => layoutStack("HStack", [{ width: 5, height: 2, firstTextBaseline: 3 }], {},
    { alignment: "firstTextBaseline" }), RangeError);
});

test("proposals distinguish missing axes, zero, and infinity", () => {
  assert.deepEqual(ProposedViewSize.zero.replacingUnspecifiedDimensions(), { width: 0, height: 0 });
  assert.deepEqual(ProposedViewSize.unspecified.replacingUnspecifiedDimensions(), { width: 10, height: 10 });
  assert.deepEqual(new ProposedViewSize({ height: Infinity }).replacingUnspecifiedDimensions({ width: 28, height: 32 }),
    { width: 28, height: Infinity });
  assert.deepEqual(layoutStack("VStack", [], ProposedViewSize.infinity), { width: 0, height: 0, frames: [] });
});

test("fractional HStack positions mirror in RTL and share spare width above spacer minimums", () => {
  const children = [{ width: 12, height: 10 }, { spacer: true, minLength: 4 },
    { spacer: true }, { width: 16, height: 12 }];
  const layout = layoutStack("HStack", children, { width: 71, height: 24 }, { spacing: 2 });
  assert.deepEqual(layout.frames, [
    { x: 0, y: 7, width: 12, height: 10 },
    { x: 14, y: 12, width: 20.5, height: 0 },
    { x: 36.5, y: 12, width: 16.5, height: 0 },
    { x: 55, y: 6, width: 16, height: 12 },
  ]);
  const rtl = layoutStack("HStack", children, layout, { spacing: 2, layoutDirection: "rightToLeft" });
  assert.deepEqual(rtl.frames, layout.frames.map(frame => ({ ...frame, x: 71 - frame.x - frame.width })));
  const minimum = layoutStack("HStack", children, ProposedViewSize.zero, { spacing: 2 });
  assert.equal(minimum.width, 38);
  assert.equal(minimum.height, 12);
  assert.deepEqual(layoutStack("HStack", children, ProposedViewSize.infinity, { spacing: 2 }), minimum);
});

test("layout uses the selected text baseline and handles vertical stretch with RTL", () => {
  const labels = [
    { width: 15, height: 20, firstTextBaseline: 7, lastTextBaseline: 16 },
    { width: 18, height: 10, firstTextBaseline: 8, lastTextBaseline: 8 },
  ];
  const first = layoutStack("HStack", labels, {}, { alignment: "firstTextBaseline" });
  assert.equal(first.height, 21);
  assert.equal(first.frames[0].y + 7, first.frames[1].y + 8);
  const last = layoutStack("HStack", labels, { height: 32 }, { alignment: "lastTextBaseline" });
  assert.equal(last.frames[0].y + 16, last.frames[1].y + 8);
  assert.equal(last.frames[0].y, 12);
  const rtl = { layoutDirection: "rightToLeft" };
  const stack = layoutStack("VStack", labels, { width: 40 }, { ...rtl, alignment: "leading" });
  assert.deepEqual(stack.frames.map(f => f.x), [25, 22]);
  const lazy = layoutStack("LazyVStack", labels, { width: 40 }, { ...rtl, alignment: "stretch" });
  assert.deepEqual(lazy.frames.map(f => f.width), [40, 40]);
  assert.deepEqual(lazy.frames.map(f => f.y), [0, 28]);
});

test("DOM binding shares child styles per root and restores individual inline declarations", () => {
  const styles = new Set();
  const doc = {
    head: { appendChild: s => styles.add(s) },
    createElement: () => ({ remove() { styles.delete(this); } }),
  };
  function host() {
    const vars = new Map([["row-gap", ["13px", "important"]]]);
    const varsStyle = {
      getPropertyValue: key => vars.get(key)?.[0] ?? "",
      getPropertyPriority: key => vars.get(key)?.[1] ?? "",
      setProperty(key, value, priority = "") {
        if (value) vars.set(key, [value, priority]);
        else vars.delete(key);
      },
    };
    const attributes = new Map();
    return {
      vars, style: varsStyle, ownerDocument: doc, getRootNode: () => doc,
      getAttribute: key => attributes.get(key) ?? null,
      setAttribute: (key, value) => attributes.set(key, value),
      removeAttribute: key => attributes.delete(key),
    };
  }
  const grid = host(), layers = host();
  grid.setAttribute("data-stack", "old");
  const disposeGrid = attachStack(grid, "Grid", { spacing: 0 });
  const disposeLayers = attachStack(layers, "ZStack");
  assert.equal(styles.size, 1);
  assert.equal(grid.getAttribute("data-stack"), "Grid");
  assert.equal(grid.style.getPropertyValue("row-gap"), "0px");
  grid.style.setProperty("color", "tomato");
  disposeGrid();
  disposeGrid();
  assert.equal(grid.getAttribute("data-stack"), "old");
  assert.deepEqual([...grid.vars], [["row-gap", ["13px", "important"]], ["color", ["tomato", ""]]]);
  assert.equal(styles.size, 1);
  disposeLayers();
  assert.equal(styles.size, 0);
  assert.equal(layers.getAttribute("data-stack"), null);
});
