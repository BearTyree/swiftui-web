import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startParks } from "../tools/parks.mjs";

let browser, server, url;
const isWebKit = process.env.BROWSER === "webkit";
before(async () => {
  server = await startParks(0);
  url = `http://127.0.0.1:${server.address().port}/detents-fixture`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = isWebKit ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t, reducedMotion = "reduce") {
  const page = await browser.newPage({
    viewport: { width: 400, height: 800 }, hasTouch: true, reducedMotion,
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(5000);
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: `<!doctype html>
    <style>
      body { margin: 0 }
      dialog { position: fixed; inset: 0; margin: 0; width: 100%; height: 100%;
        max-width: none; max-height: none; border: 0; padding: 0; overflow: hidden; }
      #backdrop { position: absolute; inset: 0; background: #0008 }
      section { position: absolute; bottom: 0; width: 100%; box-sizing: border-box;
        background: white; display: flex; flex-direction: column; user-select: none }
      #handle { flex: none; height: 40px; touch-action: none }
      #list { flex: 1; overflow: auto; min-height: 0; overscroll-behavior: contain }
      #row { width: 100%; height: 40px }
      #filler { height: 1800px }
    </style>
    <button id="open">Open</button>
    <dialog aria-label="Test">
      <div id="backdrop"></div>
      <section>
        <button id="handle">Resize</button>
        <div id="list"><button id="row">Row</button><div id="filler"></div></div>
      </section>
    </dialog>` }));
  await page.goto(url);
  await page.evaluate(async () => {
    const { attachSheet } = await import("/dist/sheet.js");
    document.querySelector("#open").focus();
    window.clicks = 0;
    document.querySelector("#row").onclick = () => ++window.clicks;
    window.sheet = attachSheet(document.querySelector("dialog"), {
      panel: document.querySelector("section"),
      backdrop: document.querySelector("#backdrop"),
      handle: document.querySelector("#handle"),
      scrollView: document.querySelector("#list"),
      presentationDetents: ["medium", "large", { height: 180 }],
    });
    await window.sheet.present();
  });
  return page;
}

const state = page => page.evaluate(() => {
  const panel = document.querySelector("section").getBoundingClientRect();
  return {
    height: panel.height, top: panel.top, selected: window.sheet.selectedDetent,
    scroll: document.querySelector("#list").scrollTop, open: window.sheet.isPresented,
  };
});

test("focus, keyboard, viewport changes and pointer dismissal preserve the panel's bottom edge", async t => {
  const page = await fixture(t);
  assert.equal((await state(page)).height, 400);
  await page.focus("#handle");
  await page.keyboard.press("ArrowUp");
  assert.equal((await state(page)).height, 800);
  await page.keyboard.press("ArrowDown");
  assert.equal((await state(page)).height, 400);
  await page.setViewportSize({ width: 800, height: 400 });
  await page.waitForFunction(() => document.querySelector("section").offsetHeight === 200);
  await page.keyboard.press("Home");
  assert.equal((await state(page)).height, 180);
  await page.mouse.move(100, 240);
  await page.mouse.down();
  await page.mouse.move(100, 350, { steps: 4 });
  assert.equal((await state(page)).top, 330);
  await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector("dialog").open);
  assert.equal(await page.evaluate(() => document.activeElement.id), "open");
});

test("reversing a running resize preserves current position and keeps the last row accessible", async t => {
  const page = await fixture(t, "no-preference");
  const delta = await page.evaluate(async () => {
    const panel = document.querySelector("section");
    const pending = window.sheet.selectDetent("large");
    const animations = panel.getAnimations();
    for (const anim of animations) anim.pause();
    await Promise.all(animations.map(anim => anim.ready));
    for (const anim of animations) anim.currentTime = 90;
    const before = panel.getBoundingClientRect().height;
    const reverse = window.sheet.selectDetent("medium");
    const after = panel.getBoundingClientRect().height;
    await Promise.all([pending, reverse]);
    return { before, after };
  });
  assert.ok(delta.before > 400 && delta.before < 800);
  assert.ok(Math.abs(delta.after - delta.before) < 0.3, JSON.stringify(delta));
  assert.equal((await state(page)).height, 400);
  const bottom = await page.evaluate(() => {
    document.querySelector("#list").scrollTop = 5000;
    return document.querySelector("#filler").getBoundingClientRect().bottom;
  });
  assert.equal(bottom, 800);
});

test("a content drag expands the panel before scrolling, preserves nested clicks and respects scrolled content", async t => {
  const page = await fixture(t);
  await page.click("#row");
  assert.equal(await page.evaluate(() => window.clicks), 1);
  await page.mouse.move(100, 700);
  await page.mouse.down();
  await page.mouse.move(100, 500, { steps: 4 });
  assert.deepEqual(await state(page), { height: 600, top: 200, selected: "medium", scroll: 0, open: true });
  await page.mouse.move(100, 240, { steps: 4 });
  assert.equal((await state(page)).scroll, 60);
  await page.mouse.up();
  assert.equal((await state(page)).selected, "large");
  await page.mouse.down();
  await page.mouse.move(100, 750, { steps: 6 });
  await page.mouse.up();
  assert.equal((await state(page)).selected, "large");
  await page.evaluate(() => { document.querySelector("#list").scrollTop = 0; });
  await page.mouse.move(100, 60);
  await page.mouse.down();
  await page.mouse.move(100, 440, { steps: 6 });
  // Hold the panel still long enough to drain the velocity estimator.
  await page.waitForTimeout(140);
  await page.mouse.up();
  assert.equal((await state(page)).selected, "medium");
  assert.equal(await page.evaluate(() => window.clicks), 1);
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 160);
  await page.waitForFunction(() => document.querySelector("#list").scrollTop > 0);
  assert.equal((await state(page)).height, 400);
});

test("touch hands expansion to the native list and collapses only from its top", { skip: isWebKit }, async t => {
  const page = await fixture(t);
  const session = await page.context().newCDPSession(page);
  function touch(type, y) {
    return session.send("Input.dispatchTouchEvent", {
      type, touchPoints: y === undefined ? [] : [{ x: 100, y, id: 1, force: 0.5 }],
    });
  }
  await touch("touchStart", 660);
  for (const y of [580, 470, 300, 170]) await touch("touchMove", y);
  assert.ok((await state(page)).scroll > 0);
  await touch("touchCancel");
  assert.equal((await state(page)).scroll, 0);
  assert.equal((await state(page)).height, 400);
  await touch("touchStart", 660);
  for (const y of [610, 555, 490, 430, 360, 265]) await touch("touchMove", y);
  await touch("touchEnd");
  assert.equal((await state(page)).selected, "large");
  await touch("touchStart", 660);
  for (const y of [590, 540, 480]) await touch("touchMove", y);
  await page.waitForTimeout(140);
  await touch("touchEnd");
  await page.waitForFunction(() => document.querySelector("#list").scrollTop > 50);
  assert.equal((await state(page)).height, 800);
  await page.evaluate(() => { document.querySelector("#list").scrollTop = 0; });
  await touch("touchStart", 180);
  for (const y of [240, 325, 400, 490, 575]) await touch("touchMove", y);
  await page.waitForTimeout(140);
  await touch("touchEnd");
  assert.equal((await state(page)).height, 400);
});
