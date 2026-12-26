import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startLab } from "../tools/lab.mjs";

let browser, server, url;
before(async () => {
  server = await startLab(0);
  url = `http://127.0.0.1:${server.address().port}/`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

test("the lab exposes the demo and compiled modules only", async () => {
  for (const file of ["", "lab.js", "lab.css", "dist/index.js"]) {
    assert.equal((await fetch(url + file, { method: "HEAD" })).status, 200, file);
  }
  for (const file of ["package.json", "tools/lab.mjs", "src/index.ts", "dist/index.d.ts"]) {
    assert.equal((await fetch(url + file)).status, 404, file);
  }
});

async function phone(t) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector("#curve").getAttribute("d"));
  return page;
}

test("touch presets redraw the graph and reset restores both the spring and corner shape", async t => {
  const page = await phone(t);
  const curve = () => page.locator("#curve").getAttribute("d");
  const surface = page.locator('#puck [data-view="GlassSurface"]');
  const initialCurve = await curve(), initialClip = await surface.evaluate(el => getComputedStyle(el).clipPath);
  const waitForClip = (reset) => page.waitForFunction(({ initialClip, reset }) => {
    const current = getComputedStyle(document.querySelector('#puck [data-view="GlassSurface"]')).clipPath;
    return current.startsWith("path(") && (current === initialClip) === reset;
  }, { initialClip, reset });
  assert.match(initialClip, /^path\(/);
  await page.getByText("Bouncy", { exact: true }).tap();
  assert.ok(await page.locator('[value="bouncy"]').isChecked());
  assert.notEqual(await curve(), initialCurve);
  const radius = page.locator("#radius");
  await radius.press("ArrowRight");
  assert.equal(await radius.inputValue(), "22");
  await waitForClip(false);
  await page.locator("#reset").tap();
  assert.ok(await page.locator('[value="snappy"]').isChecked());
  assert.equal(await radius.inputValue(), "21");
  assert.equal(await curve(), initialCurve);
  await waitForClip(true);
});

test("reset restores the values and painted tracks of all three sliders", async t => {
  const page = await phone(t);
  const sliders = page.getByRole("slider");
  const positions = () => sliders.evaluateAll(controls => controls.map(control =>
    [control.valueAsNumber, control.style.getPropertyValue("--ui-slider-progress")]));
  const initial = await positions();
  assert.equal(initial.length, 3);
  for (const slider of await sliders.all()) await slider.press("End");
  assert.deepEqual(await positions(), [[1.2,"1"], [.35,"1"], [32,"1"]]);
  await page.getByRole("button", { name: "Reset" }).tap();
  assert.deepEqual(await positions(), initial);
});

test("appearance switches the tile material without losing spring settings and survives reload", async t => {
  const page = await phone(t);
  const appearance = page.getByRole("radiogroup", { name: "Appearance" });
  async function checkTheme(theme) {
    assert.ok(await appearance.locator(`input[name="theme"][value="${theme}"]`).isChecked());
    assert.equal(await page.locator("body").getAttribute("data-ui-theme"), theme);
    const surface = page.locator('#puck [data-view="GlassSurface"]');
    assert.equal(await surface.isVisible(), theme === "liquidGlass");
    const paint = theme === "classic" ? page.locator("#puck") : surface;
    const filter = await paint.evaluate(el => getComputedStyle(el).backdropFilter);
    if (theme === "classic") assert.equal(filter, "none");
    else assert.match(filter, /blur\(/);
  }
  await checkTheme("liquidGlass");
  await page.getByText("Bouncy", { exact: true }).tap();
  await page.locator("#radius").press("ArrowRight");
  await appearance.getByText("Classic", { exact: true }).tap();
  await checkTheme("classic");
  assert.ok(await page.locator('[value="bouncy"]').isChecked());
  assert.equal(await page.locator("#radius").inputValue(), "22");
  await page.reload();
  await checkTheme("classic");
  await appearance.getByText("Liquid Glass", { exact: true }).tap();
  await checkTheme("liquidGlass");
});

test("keyboard movement honors reduced motion and keeps the tile on the resized track", async t => {
  const page = await phone(t);
  async function checkEndpoint(side, width) {
    const state = await page.evaluate(side => {
      const puck = document.querySelector("#puck");
      const tile = puck.getBoundingClientRect();
      const track = document.querySelector("#track").getBoundingClientRect();
      return {
        gap: Math.abs(tile[side] - track[side]),
        animations: puck.getAnimations().length,
        width: document.documentElement.clientWidth,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    }, side);
    assert.equal(state.width, width);
    assert.equal(state.overflow, 0);
    assert.equal(state.animations, 0);
    assert.ok(state.gap < 1, `Tile is ${state.gap}px away from the ${side} stop`);
  }
  const move = page.locator("#move");
  await checkEndpoint("left", 390);
  await move.press("Enter");
  await checkEndpoint("right", 390);
  await page.setViewportSize({ width: 320, height: 640 });
  // Let ResizeObserver recompute the stops before checking the new endpoint.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await checkEndpoint("right", 320);
  await move.press("Space");
  await checkEndpoint("left", 320);
});

test("the ruler stays aligned inside the lens during a mouse drag and reduced-motion snap", async t => {
  const page = await phone(t);
  const tile = await page.locator("#puck").boundingBox();
  const lens = page.locator('#puck [data-view="ArtworkBackdrop"]');
  async function checkMarker(offset) {
    // The clear material diffuses the stop tick. Track its green peak across
    // the inside of the lens and ignore the reflections along the rim.
    await page.waitForFunction(offset => {
      const canvas = document.querySelector('#puck [data-view="ArtworkBackdrop"]');
      const { width, height } = canvas;
      const line = canvas.getContext("2d").getImageData(0, height / 2, width, 1).data;
      let peak = 0, marker;
      for (let x = Math.ceil(width / 8); x < width * 7 / 8; x++) {
        const green = line[4 * x + 1] - line[4 * x];
        if (line[4 * x + 3] === 255 && green > peak) {
          peak = green;
          marker = (x + .5) * 64 / width;
        }
      }
      return peak >= 12 && Math.abs(marker - (32 + offset)) < 2;
    }, offset);
  }
  await checkMarker(0);
  await page.mouse.move(tile.x + 32, tile.y + 32);
  await page.mouse.down();
  await page.mouse.move(tile.x + 46, tile.y + 32, { steps: 4 });
  await checkMarker(-14);
  await page.mouse.up();
  await checkMarker(0);
  await page.getByText("Classic", { exact: true }).tap();
  assert.equal(await lens.isVisible(), false);
  await page.getByText("Liquid Glass", { exact: true }).tap();
  await checkMarker(0);
  await page.emulateMedia({ contrast: "more" });
  await lens.waitFor({ state: "hidden" });
});
