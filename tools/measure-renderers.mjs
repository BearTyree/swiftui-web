// Isolate one Vista lens. Each backend starts on a fresh page with the photo
// decoded. Submission time includes JS and driver stalls, not GPU completion.
import { existsSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { startVista } from "./vista.mjs";

async function measure(renderer) {
  const { attachGlassEffect } = await import("/dist/glass.js");
  const photo = document.querySelector("img");
  const canvas = document.querySelector("canvas");
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  await photo.decode();
  await frame();
  let ink;
  const start = performance.now();
  const effect = attachGlassEffect(canvas, {
    sources: [photo], renderer, scale: 2, finish: "clear", colorScheme: "dark",
    onInkChange(value) { ink = value; },
  });
  const attachMs = performance.now() - start;
  try {
    if (!effect.renderer) throw Error("Missing renderer info. Rebuild the library first.");
    if (effect.renderer !== renderer) return { requested: renderer, fallback: effect.renderer };
    const submit = [], intervals = [];
    let last = await frame();
    for (let i = -12; i < 90; i++) {
      // Identical subpixel path regardless of refresh rate. Pan across the peaks.
      photo.style.transform = `translate3d(${260 * Math.sin(i * .07)}px,0,0)`;
      const before = performance.now();
      const drawn = effect.render();
      const elapsed = performance.now() - before;
      if (!drawn || ink !== "white" || canvas.width !== 736 || canvas.height !== 108)
        throw Error("Expected an active 2× dark lens with white ink");
      if (effect.renderer !== renderer) return { requested: renderer, fallback: effect.renderer };
      const next = await frame();
      if (i >= 0) {
        submit.push(elapsed);
        intervals.push(next - last);
      }
      last = next;
    }
    const round = x => Number(x.toFixed(2));
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    function stats(a) {
      a.sort((x, y) => x - y);
      return { mean: round(mean(a)), median: round(a[a.length >> 1]), p95: round(a[Math.floor(a.length * .95)]) };
    }
    return { renderer: effect.renderer, attachMs: round(attachMs), frames: intervals.length,
      submitMs: stats(submit), rafMs: stats(intervals), rafFps: round(1000 / mean(intervals)) };
  } finally {
    effect.dispose();
  }
}

const browser = process.env.BROWSER === "webkit" ? await webkit.launch() :
  await chromium.launch(existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    ? { channel: "chrome" } : {});
const server = await startVista(0);
try {
  console.log(browser.browserType().name(), browser.version(), "368×54 at 2× · Zion");
  for (const renderer of ["canvas", "webgl2"]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await page.route("**/lens", route => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><style>
        body { overflow: hidden }
        img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover }
        canvas { position: absolute; left: 456px; top: 310px; width: 368px; height: 54px; border-radius: 27px }
      </style><img src="/photos/zion-1.jpg"><canvas></canvas>`,
    }));
    await page.goto(`http://127.0.0.1:${server.address().port}/lens`);
    const result = await page.evaluate(measure, renderer);
    // Headless WebGL can use a software driver. Probe after timing to avoid
    // warming the first context and shader compiler before attach().
    if (result.renderer === "webgl2") result.driver = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (!gl) return "unknown";
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      return gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    });
    console.log(JSON.stringify(result));
    await page.close();
  }
} finally {
  server.close();
  await browser.close();
}
