import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

// Only the flat centerline has zero refraction. Track the same image pixels
// there so a real photo seam crossing the control doesn't count as flashing.
async function sample(page) {
  return page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const canvas = document.querySelector("nav canvas");
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const inset = Math.ceil(28 * scale);
    const row = canvas.getContext("2d").getImageData(
      inset, canvas.height >> 1, canvas.width - 2 * inset, 1).data;
    const luma = [];
    for (let i = 0; i < row.length; i += 4) {
      if (row[i + 3] !== 255) throw Error("Missing lens coverage while dragging");
      luma.push(.2126 * row[i] + .7152 * row[i + 1] + .0722 * row[i + 2]);
    }
    const x = document.querySelector("#track").getBoundingClientRect().left;
    return { x, scale, luma };
  });
}

test("slow drag from Inspiration Point to Sunset Point keeps the glass tone continuous", async t => {
  const server = await startVista(0);
  t.after(() => server.close());
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1512, height: 837 }, deviceScaleFactor: 2,
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/#bryce-canyon-1`);
  await page.locator("nav[data-ink]").waitFor();
  await page.locator("#track img").evaluateAll(images => Promise.all(images.map(i => i.decode())));
  await page.mouse.move(1508, 377);
  await page.mouse.down();
  await page.mouse.move(808, 377, { steps: 8 });
  let previous = await sample(page);
  let peak = 0;
  // Cross the old foreground switch around 798 CSS px of travel.
  for (let distance = 704; distance <= 856; distance += 4) {
    await page.mouse.move(1508 - distance, 377);
    const current = await sample(page);
    assert.ok(Math.abs(current.x + distance) < 1, "track did not follow the mouse");
    const dx = Math.round((previous.x - current.x) * current.scale);
    const delta = previous.luma.slice(dx).map((v, i) => Math.abs(v - current.luma[i]));
    delta.sort((a, b) => a - b);
    peak = Math.max(peak, delta[delta.length >> 1]);
    previous = current;
  }
  await page.mouse.up();
  await page.getByRole("heading", { name: "Sunset Point", exact: true }).waitFor();
  t.diagnostic(`Peak median luma change for matching image pixels: ${peak.toFixed(2)} / 255`);
  assert.ok(peak <= 5, `glass flashed by ${peak.toFixed(2)} levels in one step`);
});
