// Diagnostic for static Vista scenes. Measure the rendered backdrop under
// opaque glyph interiors, excluding antialiased fringe and text shadows.
import { existsSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { startVista } from "./vista.mjs";

// Runs in the page so the browser can decode its own PNGs.
async function measureInk({ screenshot, mask, clip }) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  async function pixels(png) {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height).data;
  }
  const background = await pixels(screenshot);
  const stencil = await pixels(mask);
  const scale = canvas.width / clip.width;
  function linear(channel) {
    const v = channel / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  }
  function luminance(rgb, p = 0) {
    return .2126 * linear(rgb[p]) + .7152 * linear(rgb[p+1]) + .0722 * linear(rgb[p+2]);
  }
  const result = {};
  for (const glyph of document.querySelectorAll("header button:not([aria-current]) :is(span, svg)")) {
    const box = glyph.getBoundingClientRect();
    if (!box.width) continue; // Text is hidden at phone widths.
    const key = glyph.closest("button").id + (glyph.matches("span") ? " text" : " icon");
    ctx.fillStyle = getComputedStyle(glyph).color;
    ctx.fillRect(0, 0, 1, 1);
    const ink = luminance(ctx.getImageData(0, 0, 1, 1).data);
    const values = [];
    for (let y = Math.floor(box.top * scale); y < box.bottom * scale; y++) {
      for (let x = Math.floor(box.left * scale); x < box.right * scale; x++) {
        const p = (y * canvas.width + x) * 4;
        if (stencil[p] < 245) continue;
        const under = luminance(background, p);
        values.push((Math.max(ink, under) + .05) / (Math.min(ink, under) + .05));
      }
    }
    if (!values.length) throw Error("No samples under " + key);
    values.sort((a, b) => a - b);
    result[key] = { min: values[0], p05: values[Math.floor(.05 * values.length)] };
  }
  return result;
}

async function run(browser, url, width, height) {
  const page = await browser.newPage({
    viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: "reduce",
    hasTouch: width < 500, isMobile: width < 500,
  });
  await page.goto(url);
  await page.locator("#film [aria-current]").waitFor();
  const header = await page.locator("header").boundingBox();
  const clip = { x: 0, y: 0, width, height: Math.ceil(header.y + header.height) };
  const capture = async () => (await page.screenshot({ clip })).toString("base64");
  // One geometry mask per viewport. The fixed toolbar stays put as photos turn.
  const style = await page.addStyleTag({ content: `
    header, header button, header nav { background: black !important; color: white !important }
    header * { filter: none !important; text-shadow: none !important }
    header canvas, header .glass::after { visibility: hidden !important }
  ` });
  const mask = await capture();
  await style.evaluate(el => el.remove());
  await page.addStyleTag({ content: "header button :is(span, svg) { visibility: hidden !important }" });
  const rows = [];
  for (const button of await page.locator("#film button").all()) {
    const photo = await button.evaluate(async el => {
      el.click();
      await document.querySelector("#track img:nth-child(2)").decode();
      // Let the load event, lens repaint and adaptive ink selection finish.
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return document.querySelector("#title").textContent;
    });
    const result = await page.evaluate(measureInk, { mask, clip, screenshot: await capture() });
    rows.push({ photo, result });
  }
  await page.close();
  console.log(width + "×" + height + " at 2× · " + rows.length + " photos");
  if (rows.length !== 32) throw Error("Incomplete gallery");
  for (const key of Object.keys(rows[0].result)) {
    const threshold = key.endsWith("text") ? 4.5 : 3;
    const worst = rows.reduce((a, b) => a.result[key].min < b.result[key].min ? a : b);
    if (worst.result[key].min < threshold) process.exitCode = 1;
    const low = rows.filter(row => row.result[key].p05 < threshold).length;
    console.log(key + " · minimum " + worst.result[key].min.toFixed(2) + " on " + worst.photo +
      " · p05 below " + threshold + " in " + low + "/" + rows.length);
  }
}

const browser = process.env.BROWSER === "webkit" ? await webkit.launch() :
  await chromium.launch(existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    ? { channel: "chrome" } : {});
const server = await startVista(0);
try {
  console.log(browser.browserType().name(), browser.version());
  const url = "http://127.0.0.1:" + server.address().port + "/";
  await Promise.all([run(browser, url, 1512, 837), run(browser, url, 1280, 800),
    run(browser, url, 1024, 768), run(browser, url, 390, 844)]);
} finally {
  await browser.close();
  server.close();
}
