import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

let browser, server;
before(async () => {
  server = await startVista(0);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t, disable = false) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route("**/fixture", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><style>
      img { position:absolute; left:0; top:0; width:512px; height:304px; object-fit:cover }
      img + img { left:512px }
      canvas { position:absolute; top:108px; left:64px; width:360px; height:54px }
    </style><img src="/photos/zion-1.jpg"><img src="/photos/glacier-1.jpg"><canvas></canvas><canvas></canvas>`,
  }));
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.evaluate(async disable => {
    // Capture the actual renderer's context. A fallback after a shader
    // failure must fail the parity test even when the output looks correct.
    window.contexts = [];
    for (const Type of [HTMLCanvasElement, window.OffscreenCanvas]) {
      if (!Type) continue;
      const original = Type.prototype.getContext;
      Type.prototype.getContext = function(type, ...args) {
        if (type !== "webgl2") return original.call(this, type, ...args);
        const context = disable ? null : original.call(this, type, ...args);
        window.contexts.push(context);
        return context;
      };
    }
    const { attachGlassEffect } = await import("/dist/index.js");
    const sources = Array.from(document.images);
    await Promise.all(sources.map(source => source.decode()));
    window.pair = (scale, clarity, adaptive, backdropBrightness = 1, colorScheme) => {
      const ink = [null, null];
      const canvases = Array.from(document.querySelectorAll("canvas"));
      const bindings = canvases.map((canvas, i) => attachGlassEffect(canvas, {
        sources, scale, clarity, finish: "clear", renderer: i ? "webgl2" : "canvas",
        reduceTransparency: false, backdropBrightness, colorScheme,
        onInkChange: adaptive ? value => { ink[i] = value; } : undefined,
      }));
      return {
        frame(dx, width = 360, height = 54, top = 108) {
          for (const source of sources) source.style.translate = dx + "px";
          for (const canvas of canvases) {
            Object.assign(canvas.style, { width: width + "px", height: height + "px", top: top + "px" });
          }
          for (const effect of bindings) if (!effect.render()) throw Error("No glass drawn");
          const [a, b] = canvases.map(canvas =>
            canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data);
          if (a.length !== b.length) throw Error("Renderer dimensions differ");
          let sum = 0, peak = 0, alpha = 0;
          for (let p = 0; p < a.length; p++) {
            const error = Math.abs(a[p] - b[p]);
            if (p % 4 === 3) {
              if (!a[p] || !b[p]) throw Error("Hole in the lens");
              alpha = Math.max(alpha, error);
            } else {
              peak = Math.max(peak, error);
              sum += error;
            }
          }
          return { renderers: bindings.map(e => e.renderer), ink: [...ink], mae: sum / (a.length * .75), peak, alpha };
        },
        dispose() { bindings.forEach(binding => binding.dispose()); },
      };
    };
  }, disable);
  return page;
}

test("clear glass stays aligned across renderers during motion, resizing and photo changes", async t => {
  const page = await fixture(t);
  const frames = await page.evaluate(() => {
    const samples = [];
    for (const options of [
      [1, 1, false], [1.5, .65, true], [2, 1, true], [2, 1, true, box => box.top < 50 ? .7 : .8],
      [1, 1, true, .75, "dark"], [2, 1, true, .75, "dark"], [2, .8, true, 1, "light"],
    ]) {
      const pair = window.pair(...options);
      // Full photo, subpixel pan, two moving joins, small control, restored size.
      samples.push(pair.frame(0), pair.frame(-32.375), pair.frame(-190.125),
        pair.frame(-315.75), pair.frame(-512, 50, 50, 8), pair.frame(-512));
      const scheme = options[4];
      if (scheme) {
        const expected = scheme === "dark" ? "white" : "black";
        if (samples.slice(-6).some(frame => frame.ink.some(ink => ink !== expected)))
          throw Error("Foreground deviated from requested scheme: " + scheme);
      }
      pair.dispose();
    }
    if (!window.contexts.length) throw Error("WebGL2 was never requested");
    return window.contexts.some(Boolean) ? samples : null;
  });
  if (!frames) return t.skip("WebGL2 context unavailable");
  assert.deepEqual(new Set(frames.map(f => f.ink[0])), new Set([null, "white", "black"]));
  t.diagnostic(`Maximum frame RGB MAE ${Math.max(...frames.map(f => f.mae)).toFixed(3)}, peak channel error ${Math.max(...frames.map(f => f.peak))}`);
  for (const [i, frame] of frames.entries()) {
    assert.deepEqual(frame.renderers, ["canvas", "webgl2"], `frame ${i}`);
    assert.equal(frame.ink[0], frame.ink[1], `frame ${i}`);
    // Texture filtering and premultiplication round at different steps.
    assert.ok(frame.mae < 1 && frame.peak <= 6 && frame.alpha <= 1, `frame ${i} ${JSON.stringify(frame)}`);
  }
});

test("adaptive lenses share one context across unmount, partial coverage and recovery", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { attachGlassEffect } = await import("/dist/index.js");
    const [small, wide] = document.querySelectorAll("canvas");
    small.style.width = "54px";
    const photo = document.images[0];
    const ink = [null, null];
    const [first, second] = [small, wide].map((canvas, i) => attachGlassEffect(canvas, {
      sources: [photo], scale: 1, finish: "clear", renderer: "webgl2", reduceTransparency: false,
      onInkChange: value => { ink[i] = value; },
    }));
    if (!window.contexts.some(Boolean)) return null;
    const initial = [first.renderer, second.renderer, ...ink];
    first.dispose();
    function frame(dx, covered) {
      photo.style.translate = dx + "px";
      if (!second.render()) throw Error("Remaining lens failed to draw");
      // At mid-height the uncovered edge lies in the flat part of the lens.
      const row = wide.getContext("2d").getImageData(0, 27, wide.width, 1).data;
      for (let x = 0; x < wide.width; x++) {
        if (row[x * 4 + 3] !== (x < covered ? 255 : 0)) throw Error("Stale coverage at x=" + x);
      }
      return second.renderer;
    }
    const frames = [frame(-32, 360), frame(-268, 180), frame(-32, 360)];
    const remaining = [...ink];
    second.dispose();
    return { initial, frames, remaining, contexts: new Set(window.contexts).size };
  });
  if (!result) return t.skip("WebGL2 context unavailable");
  assert.equal(result.contexts, 1);
  assert.deepEqual(result.initial.slice(0, 2), ["webgl2", "webgl2"]);
  assert.ok(result.initial.slice(2).every(Boolean));
  assert.equal(result.remaining[0], null);
  assert.ok(result.remaining[1]);
  assert.deepEqual(result.frames, ["webgl2", "canvas", "webgl2"]);
});

for (const disabled of [true, false]) {
  test(`clear glass falls back to canvas when WebGL2 is ${disabled ? "disabled" : "lost"}`, async t => {
    const page = await fixture(t, disabled);
    const result = await page.evaluate(disabled => {
      const pair = window.pair(2, 1, true);
      const initial = pair.frame(0);
      if (!disabled) {
        const lose = window.contexts.find(Boolean)?.getExtension("WEBGL_lose_context");
        if (!lose) return null;
        lose.loseContext();
      }
      // The fallback must paint the new image, not reuse the previous frame.
      const next = pair.frame(-512);
      pair.dispose();
      return { initial, next };
    }, disabled);
    if (!result) return t.skip("WebGL2 context loss extension unavailable");
    assert.equal(result.initial.renderers[1], disabled ? "canvas" : "webgl2");
    assert.deepEqual(result.next.renderers, ["canvas", "canvas"]);
    assert.equal(result.next.peak, 0);
    assert.equal(result.next.alpha, 0);
    assert.equal(result.next.ink[0], result.next.ink[1]);
  });
}
