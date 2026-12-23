import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

test("a flick can reverse mid-spring and keyboard paging honors reduced motion", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html>
      <style>
        body { margin: 0 }
        main { width: 400px; overflow: hidden; touch-action: pan-y pinch-zoom; user-select: none }
        section { display: flex; position: relative; left: -100%; pointer-events: none }
        span { flex: none; width: 100%; height: 100px }
      </style>
      <main><section><span>-1</span><span>0</span><span>1</span></section></main>
      <button>Next</button>` });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { attachPagerMotion, attachPaging } = await import("/dist/index.js");
    const view = document.querySelector("main"), track = document.querySelector("section");
    window.pager = attachPagerMotion(track, {
      onStep(direction) {
        if (direction === 1) track.append(track.firstElementChild);
        else track.prepend(track.lastElementChild);
      },
    });
    window.input = attachPaging(view, pager);
    document.querySelector("button").onclick = () => pager.step(1);
    // Use real pointer capture and a deterministic 45 px / 40 ms release.
    // The travel alone falls short of the 100 px threshold.
    view.addEventListener("pointerdown", event => {
      const up = new PointerEvent("pointerup", {
        pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: true,
        clientX: event.clientX - 45, clientY: event.clientY,
      });
      Object.defineProperty(up, "timeStamp", { value: event.timeStamp + 40 });
      view.dispatchEvent(up);
    }, { once: true });
    // Pause on release so the driver can inspect the spring before it finishes.
    view.addEventListener("pointerup", () => track.getAnimations()[0]?.pause());
  });

  const center = page.locator("span:nth-child(2)");
  const left = () => center.evaluate(el => el.getBoundingClientRect().left);
  const seek = time => page.locator("section").evaluate(async (track, time) => {
    const [animation] = track.getAnimations();
    await animation.ready;
    animation.currentTime = time;
  }, time);
  await page.mouse.click(200, 50);
  assert.equal(await center.textContent(), "1");
  await seek(140);
  const paused = await left();
  assert.ok(paused > 10 && paused < 250, "page is partway through a turn");

  await page.mouse.down();
  await page.mouse.move(330, 50);
  assert.ok(Math.abs(await left() - paused - 130) < 0.2, "pickup preserves the displayed offset");
  assert.equal(await page.evaluate(() => pager.isAnimating), false);
  const previous = await page.locator("span:first-child").evaluate(el => el.getBoundingClientRect().left);
  await page.mouse.up();
  assert.equal(await center.textContent(), "0");
  await seek(0);
  assert.ok(Math.abs(await left() - previous) < 0.2, "recycling keeps the selected tile in place");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !pager.isAnimating);
  assert.equal(await left(), 0);
  await page.getByRole("button").press("Enter");
  assert.equal(await center.textContent(), "1");
  assert.equal(await left(), 0);
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
  assert.equal(await page.evaluate(() => {
    input.dispose();
    pager.dispose();
    return document.querySelector("section").style.translate;
  }), "");
  assert.deepEqual(errors, []);
});
