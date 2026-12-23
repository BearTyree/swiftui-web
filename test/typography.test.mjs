import assert from "node:assert/strict";
import test from "node:test";
import { semanticTokens } from "../dist/environment.js";
import { Font, fontMetrics, fontStyle } from "../dist/typography.js";
import { prepareText } from "../dist/pretext.js";

test("semantic font styles inherit the live scope and emit framework-safe CSS", () => {
  const style = fontStyle(Font.headline, { design: "rounded", italic: true, monospacedDigit: true });
  assert.equal(style.fontWeight, 600);
  assert.match(style.fontFamily, /^ui-rounded/);
  assert.equal(style.fontSize, "calc(1.0625rem * var(--ui-font-scale, 1))");
  assert.equal(style.fontVariantNumeric, "tabular-nums");
  assert.equal(style.fontStyle, "italic");
  assert.equal(Number(style.lineHeight), 22 / 17);
  assert.equal(fontStyle(Font.headline, { weight: "thin" }).fontWeight, 200);
  assert.ok(Object.isFrozen(Font.headline));
  assert.equal(fontStyle(Font.body).fontWeight, 400);
});

test("relative font metrics follow the same scale as the environment at multiple root sizes", () => {
  for (const font of Object.values(Font).filter(v => typeof v === "object")) {
    for (const dynamicTypeSize of ["xSmall", "large", "xxxLarge", "accessibility2", "accessibility5"]) {
      const css = fontStyle(font, { dynamicTypeSize });
      const scale = Number(semanticTokens({ dynamicTypeSize }).fontScale);
      assert.match(css.fontSize, /rem$/);
      for (const rootFontSize of [12, 16, 20]) {
        const { size, lineHeight } = fontMetrics(font, { dynamicTypeSize, rootFontSize });
        assert.ok(Math.abs(size - font.size * scale * rootFontSize / 16) < 1e-9);
        assert.ok(Math.abs(size - parseFloat(css.fontSize) * rootFontSize) < 1e-9);
        assert.ok(Math.abs(lineHeight - size * Number(css.lineHeight)) < 1e-9);
      }
    }
  }
  const custom = Font.system(16, 20, "bold");
  assert.equal(fontMetrics(Font.system(16)).lineHeight, 20);
  assert.match(fontMetrics(custom, { italic: true, design: "serif" }).canvasFont, /^italic 700 16px ui-serif/);
  assert.throws(() => Font.system(0, 20), RangeError);
  assert.throws(() => Font.system(16, Infinity), RangeError);
  assert.throws(() => fontMetrics(custom, { rootFontSize: NaN }), RangeError);
  assert.throws(() => fontStyle(custom, { dynamicTypeSize: "invalid" }), RangeError);
});

test("Pretext measures once and reflows cached runs across widths without DOM access", () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "OffscreenCanvas");
  let measured = 0;
  globalThis.OffscreenCanvas = class {
    getContext() {
      return { measureText(text) { measured++; return { width: text.length * 8 }; } };
    }
  };
  try {
    const p = prepareText("Hello world");
    const count = measured;
    assert.ok(count > 0);
    assert.deepEqual(p.measure(200), { width: 88, height: 22, lineCount: 1 });
    assert.deepEqual(p.measure(48), { width: 40, height: 44, lineCount: 2 });
    assert.deepEqual(p.lines(48).map(line => line.text.trim()), ["Hello", "world"]);
    assert.equal(measured, count);
    for (const width of [0, -1, Infinity, NaN]) assert.throws(() => p.measure(width), RangeError);
    const lyric = prepareText("Two\nlines", Font.title, { whiteSpace: "pre-wrap", rootFontSize: 24 });
    assert.equal(lyric.measure(200).height, 2 * 34 * 1.5);
  } finally {
    if (saved) Object.defineProperty(globalThis, "OffscreenCanvas", saved);
    else delete globalThis.OffscreenCanvas;
  }
});
