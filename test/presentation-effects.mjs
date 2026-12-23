import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(() => browser?.close());

async function fixture(t) {
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(5000);
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html>
      <style>
        dialog { margin:0; padding:0; border:none; width:600px; height:500px; touch-action:pan-x }
        #source { display:block; width:40px; height:40px }
        #destination { width:140px; height:140px }
      </style>
      <button id="trigger"><span id="source"></span></button>
      <button id="notice" style="opacity:.7;translate:5px 8px">New</button>
      <dialog>
        <div id="background" style="opacity:.8!important"></div>
        <div id="destination"></div>
        <header style="translate:3px 7px">Title</header>
        <footer>Done</footer>
        <aside>More</aside>
      </dialog>` });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    const file = fileURLToPath(new URL(".." + path, import.meta.url));
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: "text/javascript", path: file });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { attachMatchedPresentation, appear } = await import("/dist/index.js");
    window.appear = appear;
    const find = selector => document.querySelector(selector);
    window.attach = layers => attachMatchedPresentation(find("dialog"), {
      trigger: find("#trigger"), source: find("#source"), destination: find("#destination"), layers,
      onProgress(p) { window.progress = p; },
    });
  });
  return page;
}

test("background, content and overlays follow the same drag through reversal and reduced motion", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    window.presentation = attach({
      background: document.querySelector("#background"),
      content: document.querySelectorAll("header,footer"),
      overlay: document.querySelector("aside"),
    });
    await presentation.present();
  });
  const read = () => page.evaluate(() => {
    const css = selector => getComputedStyle(document.querySelector(selector));
    return {
      progress, width: document.querySelector("#destination").getBoundingClientRect().width,
      back: Number(css("#background").opacity),
      front: ["header", "footer", "aside"].map(selector => Number(css(selector).opacity)),
      translate: css("header").translate, overlay: css("aside").translate,
    };
  });
  await page.mouse.move(300, 100);
  await page.mouse.down();
  await page.mouse.move(300, 245);
  const half = await read();
  assert.ok(Math.abs(half.progress - .5) < .001 && Math.abs(half.width - 90) < .01);
  assert.equal(half.back, .65);
  assert.ok(half.front.every(opacity => Math.abs(opacity - .27 / .77) < .001));
  assert.equal(half.translate, "0px 47.5px");
  assert.equal(half.overlay, "none");
  await page.mouse.move(300, 361);
  const low = await read();
  assert.deepEqual(low.front, [0, 0, 0]);
  assert.equal(low.back, .13);
  await page.mouse.move(300, 245);
  assert.deepEqual(await read(), half);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => getComputedStyle(document.querySelector("header")).translate === "0px");
  assert.deepEqual(await read(), { ...half, translate: "0px" });
  await page.evaluate(() => presentation.dismiss());
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => {
    presentation.dispose();
    const background = document.querySelector("#background").style;
    const header = document.querySelector("header").style;
    return [document.querySelector("dialog").open, background.opacity, background.getPropertyPriority("opacity"),
      header.translate, header.opacity, document.querySelector("aside").style.opacity];
  }), [false, "0.8", "important", "3px 7px", "", ""]);
});

test("invalid layer setup releases all acquired properties and the matched destination", async t => {
  const page = await fixture(t);
  assert.deepEqual(await page.evaluate(() => {
    const background = document.querySelector("#background");
    let error;
    try { attach({ background, content: document.querySelector("#destination") }); }
    catch (reason) { error = reason.name; }
    const original = background.style.opacity;
    attach({ background }).dispose();
    return [error, original, background.style.opacity];
  }), ["TypeError", "0.8", "0.8"]);
});

test("appear preserves the base offset and focus, handles replay and stops on reduced motion", async t => {
  const page = await fixture(t);
  const start = await page.evaluate(async () => {
    const button = document.querySelector("#notice");
    button.focus();
    const previous = appear(button);
    window.entrance = appear(button);
    const effects = button.getAnimations();
    effects.forEach(effect => effect.pause());
    await Promise.all(effects.map(effect => effect.ready));
    effects.forEach(effect => { effect.currentTime = 0; });
    const css = getComputedStyle(button);
    return [await previous, css.opacity, css.translate, document.activeElement === button];
  });
  assert.deepEqual(start, ["interrupted", "0", "5px 20px", true]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !document.querySelector("#notice").getAnimations().length);
  assert.deepEqual(await page.evaluate(async () => {
    const button = document.querySelector("#notice");
    const next = appear(button);
    const css = getComputedStyle(button);
    return [await entrance, await next, css.opacity, css.translate, button.getAnimations().length];
  }), ["finished", "finished", "0.7", "5px 8px", 0]);
});
