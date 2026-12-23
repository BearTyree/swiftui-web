import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { getFixture } from "../tools/compare-native.mjs";

// A saturated continuous rounded rectangle is SwiftUI's default capsule.
// Compare the browser's final composite with measured native cubics, without
// using the implementation's path builder to generate the expected outline.
const native = getFixture("corners.json", "CornerReference.swift").cases.find(({ options }) =>
  options.width === 120 && options.height === 40 && options.cornerRadius === 20 && options.style === "continuous");

async function fixture(t) {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 400, height: 400 }, deviceScaleFactor: 2 });
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({
      contentType: "text/html", body: '<!doctype html><body style="margin:20px;background:red"></body>',
    });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  return page;
}

test("glassEffect keeps the SwiftUI capsule outline as its size and axis change", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const { Button, glassEffect, mountView } = await import("/dist/index.js");
    // Isolate coverage from light, shadow and backdrop blur by measuring
    // the green channel. The material and geometry use library defaults.
    const button = Button({ "aria-label": "Player", style: "display:block;--glass-tint:#0f0" });
    mountView(document.body, glassEffect(button));
  });

  const button = page.getByRole("button", { name: "Player" });
  const results = [];
  for (const [width, height] of [[360, 120], [120, 360], [240, 80]]) {
    await button.evaluate((el, [w, h]) => {
      el.style.width = w + "px";
      el.style.height = h + "px";
    }, [width, height]);
    const png = (await button.screenshot()).toString("base64");
    const error = await page.evaluate(async ({ png, cubics }) => {
      const img = new Image();
      img.src = "data:image/png;base64," + png;
      await img.decode();
      const canvas = document.createElement("canvas");
      const w = canvas.width = img.width, h = canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const actual = ctx.getImageData(0, 0, w, h).data;
      ctx.clearRect(0, 0, w, h);
      const r = Math.min(w, h) / 2;
      ctx.scale(r / 20, r / 20);
      if (h > w) ctx.transform(0, 1, 1, 0, 0, 0);
      ctx.beginPath();
      for (const [x, y, ...points] of cubics) {
        ctx.lineTo(x, y);
        ctx.bezierCurveTo(...points);
      }
      ctx.fill();
      const expected = ctx.getImageData(0, 0, w, h).data;
      // The largest difference from semicircular ends is along the long
      // edges just before the straight section. Integrate subpixel coverage
      // over a band to tolerate small differences in antialiasing.
      let total = 0, columns = 0;
      for (let x = Math.ceil(.73 * r); x < .98 * r; ++x) {
        for (const u of [x, 6 * r - 1 - x]) {
          for (const side of [0, 1]) {
            let delta = 0;
            for (let y = 0; y < .1 * r; ++y) {
              const v = side ? 2 * r - 1 - y : y;
              const i = 4 * (w > h ? u + v * w : v + u * w);
              delta += actual[i + 1] - expected[i + 3];
            }
            total += Math.abs(delta) / 255;
            ++columns;
          }
        }
      }
      return total / columns;
    }, { png, cubics: native.cubics });
    results.push({ width, height, error });
    t.diagnostic(`${width}×${height} mean shoulder error ${error.toFixed(3)} device pixels`);
  }
  // Clipping the entire button would erase its outer shadow and focus ring.
  // Read the backdrop just below the middle of the long edge, before and
  // after keyboard focus. Its red background has no blue component.
  async function outside() {
    const box = await button.boundingBox();
    const png = await page.screenshot({ clip: {
      x: box.x + box.width / 2, y: box.y + box.height + 1, width: 4, height: 8,
    } });
    return page.evaluate(async data => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      return { red: Math.min(...pixels.filter((_, i) => i % 4 === 0)),
        blue: Math.max(...pixels.filter((_, i) => i % 4 === 2)) };
    }, png.toString("base64"));
  }
  const shadow = await outside();
  assert.ok(shadow.red < 249, "missing outer shadow " + JSON.stringify(shadow));
  await page.keyboard.press("Tab");
  await button.focus(); // macOS WebKit can skip buttons during Tab navigation.
  const focus = await outside();
  assert.ok(focus.blue > shadow.blue + 100, "missing focus ring " + JSON.stringify(focus));
  for (const result of results) assert.ok(result.error < .65, JSON.stringify(result));
});

test("glass clips only its paint layer and restores the host after a label update", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Button, glassEffect, mountView, attachGlassSurface } = await import("/dist/index.js");
    const control = glassEffect(Button({style:"width:48px;height:48px"}, "Play"));
    const screen = mountView(document.body,control);
    function path() {
      return getComputedStyle(control.querySelector("[data-view=GlassSurface]")).clipPath;
    }
    function segments() { return (path().match(/C/gi) || []).length; }
    const circular = segments();
    control.replaceChildren("Pause");
    await new Promise(requestAnimationFrame);
    const count = control.querySelectorAll("[data-view=GlassSurface]").length;
    const uncut = getComputedStyle(control).clipPath;
    screen.dispose();
    document.body.append(control);
    const rounded = attachGlassSurface(control,{cornerStyle:"continuous",radius:24});
    const continuous = segments();
    rounded.dispose();
    control.style.width = "140px";
    const explicit = mountView(document.body, glassEffect(Button(
      { style:"width:140px;height:48px" }, "Retry"), {cornerStyle:"circular", artwork:false}));
    const paint = document.querySelector("[data-view=GlassSurface]");
    const capsule = (getComputedStyle(paint).clipPath.match(/C/gi) || []).length;
    explicit.dispose();
    await new Promise(requestAnimationFrame);
    return { circular, continuous, capsule, count, uncut, text:control.textContent,
      leftover:control.querySelectorAll("*").length, mounted:control.hasAttribute("data-glass") };
  });
  assert.deepEqual(result, { circular:4, continuous:12, capsule:4, count:1,
    uncut:"none", text:"Pause", leftover:0, mounted:false });
});
