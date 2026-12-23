import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test, before, after } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

let server, browser, url;
before(async () => {
  server = await startVista(0);
  url = "http://127.0.0.1:" + server.address().port + "/";
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => {
  await browser?.close();
  server?.close();
});

test("Vista preserves blue sky and catches light at both edges of the capsule", async t => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: "reduce",
  });
  t.after(() => page.close());
  // A uniform sky isolates the response of the material from scene texture.
  await page.route("**/photos/yosemite-0.jpg", route => route.fulfill({
    contentType: "image/svg+xml",
    body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
      <rect width="64" height="64" fill="#2c69b9"/></svg>`,
  }));
  await page.goto(url);
  const nav = page.locator("nav.glass[data-ink]");
  await nav.waitFor({ timeout: 5000 });
  assert.equal(await nav.getAttribute("data-ink"), "white");
  await page.addStyleTag({ content: "nav button { visibility: hidden }" });

  // Read the browser composite, independent of which renderer owns the lens.
  const png = await nav.screenshot({ scale: "device" });
  const { center, profile } = await page.evaluate(async data => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const surface = document.createElement("canvas");
    surface.width = 1;
    surface.height = image.height;
    const ctx = surface.getContext("2d");
    ctx.drawImage(image, -(image.width >> 1), 0);
    const pixels = ctx.getImageData(0, 0, 1, image.height).data;
    const mid = (image.height >> 1) * 4;
    const center = Array.from(pixels.slice(mid, mid + 3));
    const profile = [];
    for (let p = 0; p < pixels.length; p += 4) {
      profile.push(.2126 * pixels[p] + .7152 * pixels[p + 1] + .0722 * pixels[p + 2]);
    }
    return { center, profile };
  }, png.toString("base64"));

  const middle = profile[profile.length >> 1];
  const top = Math.max(...profile.slice(0, 3)) - middle;
  const bottom = Math.max(...profile.slice(-3)) - middle;
  t.diagnostic(`center RGB ${center}, top and bottom luma gains ${top.toFixed(1)}, ${bottom.toFixed(1)}`);
  // The scrim takes this raw Zion sky to roughly (33,80,140) at the lens.
  // Preserve or gently intensify that visible blue.
  assert.ok(center[2] >= 140 && center[2] - center[0] >= 108, "sky looks dull or gray");
  // Control Center's blue-sky highlights rose by ~90–110 luma levels.
  // Allow for browser resampling, but reject the old flat +34 response.
  assert.ok(Math.min(top, bottom) >= 40, "missing thin specular rim");
  assert.ok(Math.max(...profile.slice(12, -12)) - middle < 12, "highlight extends too far inward");
  assert.ok(middle - Math.min(...profile.slice(4, -4)) < 6, "dark band inside the rim");
});

test("Zion glass settles to the same color from bright and dark photos", async t => {
  const page = await browser.newPage({
    viewport: { width: 1512, height: 837 }, deviceScaleFactor: 2, reducedMotion: "reduce",
  });
  t.after(() => page.close());
  await page.goto(url + "#zion-1");
  await page.locator("nav[data-ink]").waitFor();
  const frames = await page.evaluate(async () => {
    const nav = document.querySelector("nav");
    const canvas = nav.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const frames = [];
    for (const id of ["zion-1", "glacier-1", "zion-1", "joshua-tree", "zion-1"]) {
      // Preload for a continuous switch without a blank fallback frame
      // that could inadvertently reset the previous foreground.
      const photo = new Image();
      photo.src = "./photos/" + id + ".jpg";
      await photo.decode();
      if (location.hash !== "#" + id) {
        const changed = new Promise(resolve => window.addEventListener("hashchange", resolve, {once: true}));
        location.hash = id;
        await changed;
      }
      await document.querySelector("#track img:nth-child(2)").decode();
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      const pixel = ctx.getImageData(canvas.width * .65, canvas.height / 2, 1, 1).data;
      frames.push({ ink: nav.dataset.ink, rgb: [...pixel.slice(0, 3)] });
    }
    return frames;
  });
  // The gallery has a dark color scheme even on snow. Both adaptive
  // foreground choices are separately exercised in glass.mjs.
  assert.deepEqual(frames.map(f => f.ink), Array(5).fill("white"));
  const expected = [34, 86, 154]; // Native AirDrop interior on comparable blue sky.
  for (const i of [0, 2, 4]) {
    assert.ok(frames[i].rgb.every((c, j) => Math.abs(c - expected[j]) < 12), String(frames[i].rgb));
    assert.ok(frames[i].rgb.every((c, j) => Math.abs(c - frames[0].rgb[j]) <= 2));
  }
});

test("Hurricane Ridge matches overcast controls on the capsule and two circular buttons", async t => {
  const page = await browser.newPage({
    viewport: { width: 1512, height: 837 }, deviceScaleFactor: 2, reducedMotion: "reduce",
  });
  t.after(() => page.close());
  await page.goto(url + "#olympic-1");
  await page.locator("nav[data-ink]").waitFor();
  await page.locator("#focus[data-ink]").waitFor();
  const values = await page.evaluate(() => {
    return ["nav", "#search", "#focus"].map(selector => {
      const host = document.querySelector(selector);
      const canvas = host.querySelector("canvas");
      const { width: w, height: h } = canvas;
      const ctx = canvas.getContext("2d");
      const p = ctx.getImageData(0, 0, w, h).data;
      const x = Math.floor(w * (selector === "nav" ? .65 : .5));
      const sample = (y, column = x) => {
        const i = (y * w + column) * 4;
        return [...p.slice(i, i + 3)];
      };
      const luma = ([r,g,b]) => .2126*r + .7152*g + .0722*b;
      return {
        selector, ink: host.dataset.ink, center: sample(h >> 1),
        side: luma(sample(h >> 1, 1)),
        top: [0,1,2,4,6,8,12,16].map(y => luma(sample(y))),
        bottom: [0,1,2,4,6,8,12,16].map(y => luma(sample(h-1-y))),
      };
    });
  });
  for (const { selector, ink, center, side, top, bottom } of values) {
    t.diagnostic(selector + " RGB " + center + ", top " + top.map(Math.round) +
      ", bottom " + bottom.map(Math.round));
    assert.equal(ink, "white");
    // Compare against the native control interiors in the registered image.
    // Neighboring controls sit over slightly different regions of the clouds.
    const expected = [105, 107, 117];
    const tolerance = selector === "nav" ? 6 : 12;
    assert.ok(center.every((v,i) => Math.abs(v - expected[i]) <= tolerance), selector + " cloudy backdrop");
    assert.ok(Math.abs(side - center[1]) < 14, selector + " bright side wall");
    for (const [rows, target] of [
      [top, [240,185,137,123,115,111,107,104]],
      [bottom, [223,172,128,119,115,113,112,111]],
    ]) {
      const errors = rows.map((v,i) => Math.abs(v - target[i]));
      assert.ok(Math.max(...errors) <= 22 && errors.reduce((a,b) => a+b) / rows.length < 12,
        selector + " rim differs from reference by " + errors.map(Math.round));
    }
  }
});
