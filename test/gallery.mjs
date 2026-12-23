import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

const selectors = ["nav", "#search", "#focus", ".actions", "#previous", "#next"];

// Visit each image via its real neighbors. Moving one tile at a time keeps
// the next image ready, so a load gap cannot reset the previous foreground.
async function sweep(selectors) {
  const track = document.querySelector("#track");
  const thumbs = [...document.querySelectorAll("#film img")];
  const controls = selectors.map(selector => {
    const host = document.querySelector(selector);
    const canvas = host.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    return () => {
      const { width, height } = canvas;
      const rgba = [...ctx.getImageData(width >> 1, height >> 1, 1, 1).data];
      return [selector, { ink: host.dataset.ink, rgba }];
    };
  });

  async function settle() {
    await Promise.all([...track.children].map(image => image.decode()));
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  }
  await settle();
  async function traverse(direction) {
    const arrow = document.querySelector(direction);
    const scenes = {};
    for (let step = 1; step <= thumbs.length; step++) {
      arrow.click();
      await settle();
      const image = track.children[1];
      const expected = thumbs[direction === "#next" ? step % thumbs.length : thumbs.length - step];
      if (expected.src !== image.src || Math.abs(image.getBoundingClientRect().left) > .01)
        throw Error("Gallery did not settle on " + expected.src);
      const id = image.src.split("/").pop();
      scenes[id] = Object.fromEntries(controls.map(sample => sample()));
    }
    return scenes;
  }
  return [await traverse("#next"), await traverse("#previous")];
}

describe("Vista glass after paging in both directions", { concurrency: true }, () => {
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

  for (const [width, height, dpr] of [[1512, 837, 2], [1024, 768, 1], [390, 844, 3]]) {
    test(`${width}×${height} at ${dpr}×`, async t => {
      const page = await browser.newPage({
        viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion: "reduce",
        isMobile: width < 500, hasTouch: width <= 1024,
      });
      const errors = [];
      page.on("pageerror", e => errors.push(e.message));
      t.after(() => page.close());
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.locator("#film [aria-current=true]").waitFor();
      const [next, previous] = await page.evaluate(sweep, selectors);
      assert.deepEqual(errors, []);
      assert.equal(Object.keys(next).length, 32);
      assert.deepEqual(Object.keys(previous).sort(), Object.keys(next).sort());

      const changes = [];
      // Two photos may share a color under one control. They should never
      // leave the entire toolbar and footer frozen on the same six pixels.
      for (const frames of [next, previous]) {
        const signature = frame => Object.values(frame).map(sample => sample.rgba.join(",")).join(" ");
        assert.equal(new Set(Object.values(frames).map(signature)).size, 32, "stale frame");
      }
      for (const name of selectors) {
        const distinct = new Set();
        for (const id of Object.keys(next)) {
          const a = next[id][name], b = previous[id][name];
          const key = id + " " + name;
          for (const sample of [a, b]) assert.equal(sample.rgba[3], 255, key + " incomplete coverage");
          distinct.add(a.rgba.join(","));
          const peak = Math.max(...a.rgba.map((v, i) => Math.abs(v - b.rgba[i])));
          if (a.ink !== "white" || b.ink !== "white" || peak > 2)
            changes.push(`${key} ${a.ink}/${b.ink}, peak RGB difference ${peak}`);
        }
        assert.ok(distinct.size > 1, name + " never updated its pixels");
      }
      t.diagnostic(`32 photos × 6 controls, ${changes.length} differences`);
      assert.deepEqual(changes, []);
    });
  }
});
