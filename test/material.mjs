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

// Measure the composited result. Sampling the lens canvas alone misses the
// interaction between CSS opacity, the tinted fallback and the photo scrim.
for (const color of ["#b8b8b8", "#303030", "#8b9273"]) {
  test("Vista glass keeps an even interior over " + color, async t => {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: "reduce",
    });
    t.after(() => page.close());
    await page.route("**/photos/yosemite-0.jpg", route => route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
        <rect width="64" height="64" fill="${color}"/></svg>`,
    }));
    await page.goto("http://127.0.0.1:" + server.address().port + "/");
    const nav = page.locator("nav.glass");
    await nav.locator("canvas").waitFor();
    // Keep button layout and the actual material, but remove labels, symbols
    // and the selected segment from the luminance measurement.
    await page.addStyleTag({ content: "nav button { visibility: hidden }" });
    await page.waitForFunction(() => {
      const canvas = document.querySelector("nav.glass canvas");
      const ctx = canvas.getContext("2d");
      return getComputedStyle(canvas).opacity !== "0" &&
        ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3] > 0;
    }, undefined, {timeout: 3000});
    const png = await nav.screenshot({ scale: "css" });
    const luma = await page.evaluate(async data => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const surface = document.createElement("canvas");
      const width = surface.width = image.width, height = surface.height = image.height;
      const ctx = surface.getContext("2d");
      ctx.drawImage(image, 0, 0);
      // Stay on the straight part of the capsule. Exclude the true specular edge.
      function band(y) {
        const { data } = ctx.getImageData(width / 4, y, width / 2, 4);
        let total = 0;
        for (let i = 0; i < data.length; i += 4) {
          total += .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
        }
        return total / (data.length / 4);
      }
      return [band(7), band(height / 2 - 2), band(height - 11)];
    }, png.toString("base64"));
    t.diagnostic("upper, center, lower luma " + luma.map(value => value.toFixed(1)).join(", "));
    const [top, center, bottom] = luma;
    assert.ok(Math.abs((top + bottom) / 2 - center) < 8, "unexpected interior band");
  });
}
