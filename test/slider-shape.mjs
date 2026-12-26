import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

async function fixture(t, heights, thumbVisibility) {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{width:340,height:240},deviceScaleFactor:2 });
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({
      contentType:"text/html", body:'<!doctype html><style>body{background:black;margin:0}</style>',
    });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async ({heights, thumbVisibility}) => {
    const { Slider, mountView } = await import("/dist/index.js");
    const sliders = heights.map((height,i) => Slider({
      "aria-label":"Test " + i, min:0, max:100, step:1, value:50, thumbVisibility,
      style:`display:block;width:320px;margin:0 10px;height:${height+18}px;
        --fill:red;--track:lime;--ui-slider-track-height:${height}px`,
    }));
    mountView(document.body,...sliders);
  }, {heights, thumbVisibility});
  async function pixels(control) {
    const encoded = (await control.screenshot({animations:"disabled"})).toString("base64");
    return page.evaluate(async encoded => {
      const image = new Image();
      image.src = "data:image/png;base64," + encoded;
      await image.decode();
      const canvas = document.createElement("canvas");
      const w = canvas.width = image.width, h = canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image,0,0);
      const data = ctx.getImageData(0,0,w,h).data;
      const green = (x,y) => data[(y*w + x)*4+1];
      let tallest = 0;
      for (let x = 0; x < w; ++x) {
        let count = 0;
        for (let y = 0; y < h; ++y) if (data[(y*w+x)*4] > 160) ++count;
        tallest = Math.max(tallest,count);
      }
      return { tallest, rail:Array.from({length:h},(_,y)=>green(w-70,y)).filter(g=>g>128).length };
    },encoded);
  }
  return { page, pixels, sliders:page.getByRole("slider") };
}

test("Slider draws continuous track caps and keeps the native thumb round at both endpoints", async t => {
  const {page, pixels, sliders} = await fixture(t, [80,2,3,4]);
  // For the 80pt-high case, measure 35pt in from the trailing end. The
  // continuous shoulder is over a device pixel deeper than a semicircle.
  const thick = await pixels(sliders.first());
  assert.ok(Math.abs(thick.rail - 156) <= 1, "unexpected shoulder thickness " + thick.rail);
  for (const [index,height] of [2,3,4].entries()) {
    const slider = sliders.nth(index+1);
    for (const key of ["Home","End"]) {
      await slider.press(key);
      const value = key === "Home" ? "0" : "100";
      assert.equal(await slider.inputValue(),value);
      assert.equal(await slider.evaluate(el => el.style.getPropertyValue("--position")),value+"%");
      const { tallest, rail } = await pixels(slider);
      assert.ok(tallest >= 15, "thumb cut by track clip at " + key + " " + tallest);
      if (key === "Home") assert.equal(rail,height * 2);
    }
    const box = await slider.boundingBox();
    await page.mouse.click(box.x + box.width / 2,box.y + box.height / 2);
    assert.ok(Math.abs(Number(await slider.inputValue()) - 50) <= 1);
  }
});

test("Slider onInteraction keeps the rail visible and reveals the thumb for pointer and keyboard input", async t => {
  const {page, pixels, sliders} = await fixture(t, [2], "onInteraction");
  const slider = sliders.first();
  assert.deepEqual(await pixels(slider), {tallest:4, rail:4});
  await slider.hover();
  assert.ok((await pixels(slider)).tallest >= 15, "thumb hidden on hover");
  await page.mouse.move(0, 100);
  assert.deepEqual(await pixels(slider), {tallest:4, rail:4});
  await page.keyboard.press("Tab");
  await slider.press("ArrowRight");
  assert.equal(await slider.inputValue(), "51");
  assert.ok((await pixels(slider)).tallest >= 15, "thumb hidden on keyboard focus");
  await slider.blur();
  assert.deepEqual(await pixels(slider), {tallest:4, rail:4});
});
