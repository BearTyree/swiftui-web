import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

let browser, server, url;
before(async () => {
  server = await startVista(0);
  url = `http://127.0.0.1:${server.address().port}/fixture`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t) {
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
      img { position:absolute; top:20px; left:12px; width:220px; height:100px; object-fit:cover }
      canvas { position:absolute; top:46px; left:32px; width:180px; height:48px }
    </style><canvas width="180" height="48"></canvas>`,
  }));
  await page.goto(url);
  await page.evaluate(async () => {
    const { attachGlassEffect } = await import("/dist/index.js");
    const canvas = document.querySelector("canvas");
    const context = canvas.getContext("2d");
    window.lens = {
      canvas, context,
      // Inspect the ray coordinates independently of material scattering.
      bind: (sources, options) => attachGlassEffect(canvas, { sources, radius: 24, scale: 1, finish: "none", ...options }),
      pixel: (x, y = 24) => Array.from(context.getImageData(x, y, 1, 1).data),
      async image(color) {
        const target = document.createElement("canvas");
        target.width = 256;
        target.height = 100;
        const ctx = target.getContext("2d");
        for (let x = 0; x < target.width; x++) {
          ctx.fillStyle = color ?? `rgb(${x}, 255, 0)`;
          ctx.fillRect(x, 0, 1, target.height);
        }
        const image = new Image();
        image.src = target.toDataURL();
        canvas.before(image);
        await image.decode();
        return image;
      },
    };
  });
  return page;
}

test("the lens samples inward at both rims and tracks a moving, cropped image", async t => {
  const page = await fixture(t);
  const samples = await page.evaluate(async () => {
    const { image, bind, pixel, canvas } = window.lens;
    const photo = await image();
    const effect = bind([photo]);
    function sample() {
      const rendered = effect.render();
      const { width, height } = canvas;
      return { rendered, width, height, colors: [1, 24, 90, width - 2].map(x => pixel(x)) };
    }
    const first = sample();
    photo.style.translate = "14px";
    const moved = sample();
    canvas.style.width = "140px";
    canvas.style.height = "60px";
    const resized = sample();
    effect.dispose();
    return [first, moved, resized];
  });
  for (const [i, { rendered, width, height, colors }] of samples.entries()) {
    assert.equal(rendered, true);
    assert.deepEqual([width, height], i === 2 ? [140, 60] : [180, 48]);
    // (R - B) / (G - B) recovers the ramp position even after edge lighting
    // blends all three channels toward white or black.
    const [left, flat, center, right] = colors.map(([r, g, b, a]) => {
      assert.equal(a, 255);
      return 255 * (r - b) / (g - b);
    });
    // object-fit:cover crops 18px from each side of the 256px source.
    const origin = 18 + (32 - 12) - (i ? 14 : 0);
    assert.ok(Math.abs(flat - (origin + 24)) <= 1, `flat at ${flat}`);
    assert.ok(Math.abs(center - (origin + 90)) <= 1, `center at ${center}`);
    assert.ok(left > origin + 1 + 3, `left rim sampled ${left}`);
    assert.ok(right < origin + width - 2 - 3, `right rim sampled ${right}`);
  }
});

test("two sliding photos meet under the lens without a transparent seam or stale pixels", async t => {
  const page = await fixture(t);
  const frames = await page.evaluate(async () => {
    const { image, bind, pixel } = window.lens;
    const a = await image("#ff0000"), b = await image("#0000ff");
    a.style.left = "-98px";
    b.style.left = "122px"; // The first blue pixel is at x=90 on the lens.
    const effect = bind([a, b]);
    const frames = [0, -35, 52].map(dx => {
      a.style.translate = b.style.translate = dx + "px";
      const rendered = effect.render();
      return { rendered, colors: [-2, -1, 0, 1].map(i => pixel(90 + dx + i)) };
    });
    effect.dispose();
    return frames;
  });
  for (const { rendered, colors } of frames) {
    assert.equal(rendered, true);
    const red = [255, 0, 0, 255], blue = [0, 0, 255, 255];
    assert.deepEqual(colors, [red, red, blue, blue]);
  }
});

test("reduced transparency clears old content, and disposal stops rendering", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { image, bind, pixel, context } = window.lens;
    const photo = await image();
    const effect = bind([photo]);
    const drawn = effect.render();
    effect.dispose();
    const stopped = effect.render();
    const disposedAlpha = pixel(90)[3];
    // Simulate reuse of a canvas that previously held visible pixels.
    context.fillRect(0, 0, 180, 48);
    const reduced = bind([photo], { reduceTransparency: true });
    const rendered = reduced.render();
    const alpha = pixel(90)[3];
    reduced.dispose();
    return { drawn, stopped, disposedAlpha, rendered, alpha };
  });
  assert.deepEqual(result, { drawn: true, stopped: false, disposedAlpha: 0, rendered: false, alpha: 0 });
});

test("scaled image offsets, edge positioning and frosted center stay aligned", async t => {
  const page = await fixture(t);
  const {a, b, c} = await page.evaluate(async () => {
    const { image, bind, pixel } = window.lens;
    const photo = await image();
    photo.style.objectFit = "none";
    photo.style.objectPosition = "right 8px top 0px";
    photo.style.transformOrigin = "0 0";
    photo.style.transform = "scale(1.25, 1.12)";
    const binding = bind([photo], { clarity: .3 });
    binding.render();
    const a = pixel(90), b = pixel(1);
    photo.style.objectPosition = "25% 50%";
    binding.render();
    const c = pixel(90);
    binding.dispose();
    return {a,b,c};
  });
  assert.ok(Math.abs(a[0] - (110 / 1.25 + 36 + 8)) < 3, String(a));
  assert.ok(Math.abs(a[3] - 255 * .3) < 2, String(a));
  // A large ray offset at the side must not turn the whole shoulder opaque.
  assert.equal(b[3], a[3]);
  assert.ok(Math.abs(c[0] - (110 / 1.25 + 9)) < 3, String(c));
});

test("adaptive foreground follows a moving photo without toggling near middle gray", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const {image, bind, pixel} = window.lens;
    const ramp = await image();
    // Start over dark gray, then move across and back through the threshold.
    const colors = [];
    const listener = ink => colors.push(ink);
    const sources = await Promise.all([48, 93, 97, 168, 94, 48].map(v => image('rgb(' + [v,v,v] + ')')));
    ramp.remove();
    function expose(index) {
      sources.forEach((img, i) => { img.style.left = i === index ? "12px" : "-600px"; });
    }
    expose(0);
    const effect = bind(sources, {finish:"clear", onInkChange:listener});
    const samples = [];
    for (let i = 0; i < sources.length; i++) {
      expose(i);
      effect.render();
      samples.push(pixel(90)[0]);
    }
    expose(-1);
    const empty = effect.render();
    const alpha = pixel(90)[3];
    expose(3);
    effect.render();
    effect.dispose();
    return {colors, samples, empty, alpha};
  });
  assert.deepEqual(result.colors, ["white", "black", "white", null, "black", null]);
  assert.ok(result.samples[0] < 110 && result.samples[3] > 170);
  assert.equal(result.empty, false);
  assert.equal(result.alpha, 0);
});
