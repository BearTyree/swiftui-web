// Contact sheet of the real composited toolbar. Reserve a little of each
// surrounding photo so excess lift, darkening or halos are easy to spot.
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { startVista } from "./vista.mjs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = process.env.BROWSER === "webkit" ? await webkit.launch()
  : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
const server = await startVista(0);
try {
  const page = await browser.newPage({
    viewport: { width: 1512, height: 837 }, deviceScaleFactor: 2, reducedMotion: "reduce",
  });
  await page.goto("http://127.0.0.1:" + server.address().port + "/");
  await page.locator("nav[data-ink]").waitFor();
  const frames = [];
  for (const button of await page.locator("#film button").all()) {
    const title = await button.evaluate(async el => {
      el.click();
      await document.querySelector("#track img:nth-child(2)").decode();
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      if (!el.hasAttribute("aria-current")) throw Error("Unsettled photo");
      return el.title;
    });
    const png = await page.screenshot({ clip: { x: 548, y: 16, width: 416, height: 90 } });
    frames.push({ title, src: "data:image/png;base64," + png.toString("base64") });
  }
  const sheet = await browser.newPage({ viewport: { width: 1760, height: 1000 }, deviceScaleFactor: 1 });
  await sheet.setContent(`<!doctype html><style>
    body { font: 600 14px system-ui; color: #222226; background: #f5f5f7;
      display: grid; grid-template-columns: repeat(4, 416px); gap: 18px 16px; margin: 24px }
    figure { margin: 0 }
    img { display: block; border-radius: 10px; width: 416px; height: 90px }
    figcaption { padding: 6px 2px 0 }
  </style>`);
  await sheet.evaluate(async frames => {
    for (const { title, src } of frames) {
      const figure = document.createElement("figure");
      const caption = document.createElement("figcaption");
      const image = new Image();
      image.src = src;
      caption.textContent = title;
      figure.append(image, caption);
      document.body.append(figure);
    }
    await Promise.all([...document.images].map(image => image.decode()));
  }, frames);
  mkdirSync(new URL("../artifacts/", import.meta.url), { recursive: true });
  const path = fileURLToPath(new URL("../artifacts/glass-gallery.png", import.meta.url));
  await sheet.screenshot({ path, fullPage: true });
  console.log(browser.browserType().name(), frames.length + " photos", path);
} finally {
  await browser.close();
  server.close();
}
