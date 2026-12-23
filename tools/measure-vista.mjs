import { existsSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { startVista } from "./vista.mjs";

const browser = process.env.BROWSER === "webkit" ? await webkit.launch() :
  await chromium.launch(existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    ? { channel: "chrome" } : {});
const server = await startVista(0);
try {
  for (const [width, height, dpr] of [[1440, 900, 1], [390, 844, 3]]) {
    const page = await browser.newPage({ viewport: {width, height}, deviceScaleFactor: dpr, reducedMotion:"no-preference" });
    await page.goto("http://127.0.0.1:" + server.address().port + "/");
    await page.locator("#film button").first().waitFor();
    await page.evaluate(() => Promise.all([...document.images].map(i => { i.loading = "eager"; return i.decode(); })));
    const results = await page.evaluate(async () => {
      const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
      const running = () => document.querySelector("#track").getAnimations().length;
      const toggle = () => document.querySelector("#next").click();
      const measure = async () => {
        const times = [];
        for (let i = 0; i < 4; i++) {
          let last = await raf();
          toggle();
          do {
            const next = await raf();
            times.push(next - last);
            last = next;
          } while (running());
        }
        times.sort((a,b) => a-b);
        const quantile = q => Number(times[Math.floor(q * times.length)].toFixed(1));
        return { frames: times.length, medianMs: quantile(.5), p95Ms: quantile(.95), slowestMs: quantile(.999), over25ms: times.filter(v => v > 25).length };
      };
      toggle();
      while (running()) await raf();
      const withGlass = await measure();
      // Same page, same images and navigation path. With these canvases
      // removed from layout, the renderer does no optical sampling.
      for (const el of document.querySelectorAll(".glass canvas")) el.style.display = "none";
      document.querySelector("#film button:nth-child(2)").click();
      while (running()) await raf();
      const withoutGlass = await measure();
      return { withGlass, withoutGlass };
    });
    console.log(browser.browserType().name(), browser.version(), width + "x" + height + " @" + dpr, JSON.stringify(results));
    await page.close();
  }
} finally {
  server.close();
  await browser.close();
}
