import { existsSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { navigationSpring } from "../dist/navigation.js";
import { startParks } from "./parks.mjs";

const width = 390;
const model = ms => navigationSpring.value({ from: 0, to: 1, time: Math.max(0, ms) / 1000 });

// Measure the actual sample's page geometry at animation frames. No clock mocking,
// seeks, screenshots or injected navigation. Pop starts at history dispatch.
async function record(page, push) {
  await page.evaluate(push => {
    window.trace = null;
    window.addEventListener(push ? "click" : "popstate", () => {
      const start = performance.now();
      const samples = [];
      function frame() {
        const front = document.querySelector("article.detail");
        const effect = front?.getAnimations()[0];
        if (!effect) {
          window.trace = samples;
          return;
        }
        const elapsed = performance.now() - start;
        const { x, width } = front.getBoundingClientRect();
        samples.push([elapsed, push ? 1 - x / width : x / width, effect.currentTime]);
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }, { once: true, capture: true });
  }, push);
  await page.locator(push ? '#explore .row[data-park="acadia"]' : 'article.detail .back').tap();
  await page.waitForFunction(() => window.trace !== null);
  return page.evaluate(() => window.trace);
}

function compare(samples) {
  // Interpolate between observations, using the known starting position only
  // to bracket the first crossing. RMS includes only observed positions.
  const crossing = target => {
    const i = samples.findIndex(([, x]) => x >= target);
    if (i < 0) throw Error("Incomplete navigation measurement. Check browser animations.");
    const [t0, x0] = samples[i - 1] ?? [0, 0];
    const [t1, x1] = samples[i];
    return t0 + (t1 - t0) * (target - x0) / (x1 - x0);
  };
  const rms = clock => width * Math.sqrt(samples.reduce((sum, point) =>
    sum + (model(clock(point)) - point[1]) ** 2, 0) / samples.length);
  const raw = rms(([elapsed]) => elapsed);
  const timeline = rms(([, , time]) => time ?? 0);
  // Same offset search as the companion macOS NavigationStack measurement.
  let shift = 0, aligned = raw;
  for (let i = -100; i <= 1000; i++) {
    const residual = rms(([elapsed]) => elapsed - i / 10);
    if (residual < aligned) { shift = i / 10; aligned = residual; }
  }
  return [crossing(.5), crossing(.9), crossing(.99), shift, raw, aligned, timeline];
}

const server = await startParks(0);
let browser;
try {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  const page = await browser.newPage({
    viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(5000);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  console.log(`Parks, ${browser.browserType().name()} ${browser.version()}, ${width} CSS px, headless`);
  console.log("50%, 90%, 99% from click (push) or popstate (pop). Timeline RMS uses Web Animations currentTime.");
  const pushes = [], pops = [];
  for (let i = 0; i < 3; i++) {
    pushes.push(compare(await record(page, true)));
    pops.push(compare(await record(page, false)));
  }
  for (const [direction, traces] of [["push", pushes], ["pop", pops]]) {
    const median = traces[0].map((_, i) => traces.map(run => run[i]).sort((a, b) => a - b)[1].toFixed(3));
    const [half, near, end, shift, raw, aligned, timeline] = median;
    console.log(`${direction} median of 3  ${half} ms   ${near} ms   ${end} ms   shift ${shift} ms   RMS ${raw} px   aligned RMS ${aligned} px   timeline RMS ${timeline} px`);
  }
} finally {
  await browser?.close();
  server.close();
}
