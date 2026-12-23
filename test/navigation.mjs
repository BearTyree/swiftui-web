import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startParks } from "../tools/parks.mjs";

let browser, server, url;
before(async () => {
  server = await startParks(0);
  url = `http://127.0.0.1:${server.address().port}/navigation-fixture`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t, reducedMotion = "no-preference") {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(5000);
  await page.route(url, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(url);
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    main { position: relative; overflow: hidden; width: 390px; height: 800px }
    section { position: absolute; inset: 0; background: white }
  </style>
  <main><section id="root"><button id="opener">Show detail</button></section></main>`);
  await page.evaluate(async () => {
    const { attachNavigationStack } = await import("/dist/index.js");
    const host = document.querySelector("main");
    const root = document.querySelector("#root");
    const detail = document.createElement("section");
    detail.id = "detail";
    detail.innerHTML = '<button id="back">Back</button>';
    const pops = [];
    const stack = attachNavigationStack(host, root, {
      onPop: (page, reason) => pops.push([page.id, reason]),
    });
    function push() {
      root.querySelector("button").focus();
      return stack.push(detail, { focus: detail.querySelector("button") });
    }
    const state = () => ({
      current: stack.current.id, depth: stack.depth, focused: document.activeElement.id,
      pops, mounted: detail.isConnected, inert: root.inert, effects: document.getAnimations().length,
    });
    window.fixture = { host, root, detail, pops, stack, push, state };
  });
  return page;
}

test("reversing a moving push preserves both page positions and restores the opener", { timeout: 12000 }, async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { stack, push, root, detail, state } = window.fixture;
    const opening = push();
    const animations = document.getAnimations();
    for (const effect of animations) effect.pause();
    await Promise.all(animations.map(effect => effect.ready));
    // Seek the actual Web Animations timeline, independent of host CPU load.
    for (const effect of animations) effect.currentTime = 110;
    const positions = () => [detail, root].map(el => el.getBoundingClientRect().left);
    const before = positions();
    const closing = stack.pop();
    const after = positions();
    await Promise.all([opening, closing]);
    return { before, after, end: state() };
  });
  assert.ok(result.before[0] > 0 && result.before[0] < 390);
  assert.ok(result.before[1] < 0 && result.before[1] > -390);
  for (let i = 0; i < 2; i++) {
    assert.ok(Math.abs(result.after[i] - result.before[i]) < 0.25, JSON.stringify(result));
  }
  assert.deepEqual(result.end, {
    current: "root", depth: 1, focused: "opener", pops: [["detail", "programmatic"]],
    mounted: false, inert: false, effects: 0,
  });
});

test("edge swipes reject leftward motion, settle a short drag back and commit a long one", async t => {
  const page = await fixture(t);
  await page.evaluate(() => window.fixture.push());
  const state = () => page.evaluate(() => window.fixture.state());
  const offset = () => page.evaluate(() => window.fixture.detail.getBoundingClientRect().left);
  async function drag(x) {
    await page.mouse.move(10, 100);
    await page.mouse.down();
    await page.mouse.move(x, 100, { steps: 4 });
  }
  await drag(-30);
  assert.ok(Math.abs(await offset()) < 0.1);
  await page.mouse.up();
  await drag(55);
  const short = await offset();
  assert.ok(short > 10 && short < 60, `Short swipe moved the page ${short}px`);
  // Hold longer than the velocity estimator's history so release is stationary.
  await page.waitForTimeout(140);
  await page.mouse.up();
  await page.waitForFunction(() => document.getAnimations().length === 0);
  assert.ok(Math.abs(await offset()) < 0.1);
  assert.deepEqual((await state()).pops, []);
  assert.equal((await state()).depth, 2);
  await drag(300);
  assert.ok((await offset()) > 200);
  await page.mouse.up();
  await page.waitForFunction(() => !window.fixture.detail.isConnected && !document.getAnimations().length);
  assert.deepEqual((await state()).pops, [["detail", "gesture"]]);
  assert.equal((await state()).depth, 1);
});

test("Reduce Motion skips playback, restores focus at each level and leaves a clean host", async t => {
  const page = await fixture(t, "reduce");
  const result = await page.evaluate(async () => {
    const { stack, push, root, host, state, pops } = window.fixture;
    const opening = push();
    const animations = document.getAnimations().length;
    await opening;
    const detail = state();
    const nested = document.createElement("section");
    nested.id = "nested";
    nested.innerHTML = '<button id="done">Done</button>';
    await stack.push(nested, { focus: nested.querySelector("button") });
    const focused = document.activeElement.id;
    await stack.pop();
    const returned = document.activeElement.id;
    await stack.pop();
    await stack.pop(); // Popping the root is a no-op.
    const end = state();
    stack.dispose();
    stack.dispose();
    return { animations, detail, focused, returned, end, pops, children: host.childElementCount,
      translate: root.style.translate, inert: root.inert };
  });
  assert.equal(result.animations, 0);
  assert.equal(result.detail.focused, "back");
  assert.equal(result.detail.inert, true);
  assert.equal(result.focused, "done");
  assert.equal(result.returned, "back");
  assert.equal(result.end.focused, "opener");
  assert.deepEqual(result.pops, [["nested", "programmatic"], ["detail", "programmatic"]]);
  assert.equal(result.children, 1);
  assert.equal(result.translate, "");
  assert.equal(result.inert, false);
});

test("disposing during a captured swipe removes every temporary layer and cancels delivery", async t => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { push, host } = window.fixture;
    host.addEventListener("pointerdown", event => {
      window.contact = { owner: event.target, id: event.pointerId };
    });
    window.opened = push();
    for (const animation of document.getAnimations()) animation.finish();
    return window.opened;
  });
  await page.mouse.move(10, 100);
  await page.mouse.down();
  await page.mouse.move(230, 100, { steps: 3 });
  const before = await page.evaluate(() => {
    const { detail, stack } = window.fixture;
    const { owner, id } = window.contact;
    const left = detail.getBoundingClientRect().left;
    const captured = owner.hasPointerCapture(id);
    stack.dispose();
    return { left, captured, released: !owner.hasPointerCapture(id) };
  });
  assert.ok(before.left > 150);
  assert.ok(before.captured && before.released);
  await page.mouse.move(370, 100);
  await page.mouse.up();
  const end = await page.evaluate(() => {
    const { host, root, detail, pops } = window.fixture;
    return {
      pops, children: host.childElementCount, mounted: detail.isConnected,
      translate: root.style.translate, effects: document.getAnimations().length,
      hitRoot: document.elementFromPoint(10, 100) === root,
    };
  });
  assert.deepEqual(end, { pops: [], children: 1, mounted: false, translate: "", effects: 0, hitRoot: true });
});

test("matched zoom moves the photo from its source to full width and back", { timeout: 12000 }, async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { root, detail, stack, state } = window.fixture;
    const source = document.createElement("button");
    source.style.cssText = `position:absolute; left:35px; top:96px; width:320px; height:200px;
      background:forestgreen; border-radius:24px; border:0; padding:0`;
    root.append(source);
    const photo = document.createElement("header");
    photo.style.cssText = "background:forestgreen; width:100%; aspect-ratio:8/5";
    detail.prepend(photo);
    const rect = element => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return [left, top, width, height];
    };
    const origin = rect(source);
    source.focus();
    const opening = stack.push(detail, { source, sourceRadius: 24 });
    const forward = document.getAnimations();
    for (const effect of forward) effect.currentTime = 0;
    const start = rect(photo);
    const clipped = !detail.contains(document.elementFromPoint(195, 325));
    for (const effect of forward) effect.finish();
    await opening;
    const full = rect(photo);
    const closing = stack.pop();
    const reverse = document.getAnimations();
    // Read the final rendered geometry before the finish event removes the page.
    for (const effect of reverse) effect.finish();
    const returning = rect(photo);
    await closing;
    const restored = rect(source);

    const again = stack.push(detail, { source, sourceRadius: 24 });
    const effects = document.getAnimations();
    for (const effect of effects) effect.pause();
    await Promise.all(effects.map(effect => effect.ready));
    for (const effect of effects) effect.currentTime = 110;
    const halfway = rect(photo);
    const reversal = stack.pop();
    const reversed = rect(photo);
    for (const effect of document.getAnimations()) effect.finish();
    await Promise.all([again, reversal]);
    return { origin, start, clipped, full, returning, restored, halfway, reversed, end: state() };
  });
  function near(actual, expected) {
    assert.ok(actual.every((n, i) => Math.abs(n - expected[i]) < 0.5), JSON.stringify({ actual, expected }));
  }
  near(result.start, result.origin);
  assert.equal(result.clipped, true);
  near(result.full, [0, 0, 390, 243.75]);
  near(result.returning, result.origin);
  near(result.restored, result.origin);
  assert.ok(result.halfway[2] > result.origin[2] && result.halfway[2] < 390);
  near(result.reversed, result.halfway);
  assert.equal(result.end.effects, 0);
  assert.equal(result.end.mounted, false);
  assert.equal(result.end.inert, false);
});

test("zoom infers the source’s continuous corners and reflows the same paused animation", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { root, detail, host, stack } = window.fixture;
    const source = root.querySelector("button");
    source.style.cssText = "position:absolute;left:13px;top:24px;width:160px;height:80px;border-radius:40px";
    const opening = stack.push(detail, { source });
    const animation = detail.getAnimations()[0];
    animation.pause();
    await animation.ready;
    const measure = () => {
      const clip = getComputedStyle(detail).clipPath;
      // First point = horizontal shoulder meeting the straight top edge.
      const x = Number(clip.match(/M\s*([\d.]+)/i)?.[1]);
      const width = detail.getBoundingClientRect().width;
      return { width, start: x * width / detail.offsetWidth, segments: (clip.match(/C/gi) || []).length };
    };
    animation.currentTime = 0;
    const initial = measure();
    animation.currentTime = 73;
    const part = measure();
    host.style.width = "340px";
    source.style.width = "120px";
    source.style.borderRadius = "15px";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const retained = detail.getAnimations()[0] === animation && animation.currentTime === 73;
    animation.currentTime = 0;
    const updated = measure();
    for (const effect of document.getAnimations()) effect.finish();
    await opening;
    const restored = [detail.style.transform, detail.style.clipPath, detail.style.opacity];
    stack.dispose();
    return { initial, part, updated, retained, restored };
  });
  assert.equal(result.retained, true);
  for (const frame of [result.initial, result.part, result.updated]) assert.equal(frame.segments, 12);
  assert.ok(Math.abs(result.initial.start - 40 * 1.528665) < .1, JSON.stringify(result));
  assert.ok(result.part.start > 0 && result.part.width > 160 && result.part.width < 390);
  const remaining = (390 - result.part.width) / (390 - 160);
  assert.ok(Math.abs(result.part.start - remaining * result.initial.start) < .1, JSON.stringify(result));
  assert.ok(Math.abs(result.updated.width - 120) < .1 && Math.abs(result.updated.start - 15 * 1.528665) < .1,
    JSON.stringify(result));
  assert.deepEqual(result.restored, ["","",""]);
});

// These cards have room for a complete horizontal shoulder at every corner.
// Each corner contributes a start point and three cubics in TL, BL, BR, TR
// order. Read the horizontal ends in screen pixels, in CSS shorthand order.
function checkZoomCorners({ clip, width, local }, sourceWidth, radii) {
  assert.equal(clip.match(/[MLCZ]/gi)?.join("").toUpperCase(), "MCCCLCCCLCCCLCCCZ", clip);
  const p = clip.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi).map(Number);
  assert.equal(p.length, 80);
  const t = (local - width) / (local - sourceWidth);
  const shoulders = [p[0], local - p[78], local - p[40], p[38]];
  for (const [i, radius] of radii.entries()) {
    const actual = shoulders[i] * width / local / 1.528665;
    assert.ok(Math.abs(actual - t * radius) < .05, `Corner ${i} at ${t}: ${actual} vs ${t * radius}`);
  }
}

test("zoom interpolates four CSS corners through a resize and interrupted push", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { root, detail, host, stack } = window.fixture;
    const source = root.querySelector("button");
    source.style.cssText = "position:absolute;left:20px;top:64px;width:150px;height:90px;" +
      "padding:0;border:0;border-radius:0 25% 11px 40px";
    const opening = stack.push(detail, { source });
    const animation = detail.getAnimations()[0];
    animation.pause();
    await animation.ready;
    const compatible = animation.effect.getKeyframes().every(frame =>
      frame.clipPath.match(/[MLCZ]/gi)?.join("").toUpperCase() === "MCCCLCCCLCCCLCCCZ");
    const read = () => ({ clip: getComputedStyle(detail).clipPath,
      width: detail.getBoundingClientRect().width, local: detail.offsetWidth });
    animation.currentTime = 0;
    const first = read();
    animation.currentTime = 94;
    const middle = read();
    host.style.width = "330px";
    source.style.width = "120px";
    source.style.height = "68px";
    source.style.borderRadius = "0 8px 22px 15%";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const retained = detail.getAnimations()[0] === animation && animation.currentTime === 94;
    const resized = read();
    const closing = stack.pop();
    const reversed = read();
    for (const effect of document.getAnimations()) effect.finish();
    const end = read();
    await Promise.all([opening, closing]);
    return { first, middle, retained, compatible, resized, reversed, end, restored: detail.style.clipPath };
  });
  assert.ok(result.compatible);
  assert.ok(result.retained);
  assert.ok(Math.abs(result.first.width - 150) < .1 && Math.abs(result.end.width - 120) < .1);
  assert.ok(result.middle.width > 150 && result.middle.width < 390);
  assert.ok(Math.abs(result.resized.width - result.reversed.width) < .1);
  for (const frame of [result.first, result.middle]) checkZoomCorners(frame, 150, [0, 22.5, 11, 40]);
  for (const frame of [result.resized, result.reversed, result.end]) checkZoomCorners(frame, 120, [0, 8, 22, 10.2]);
  assert.equal(result.restored, "");
});

test("zoom uses the attached clip in physical order and honors a zero radius override", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { attachRoundedClip } = await import("/dist/clip.js");
    const { root, detail, stack } = window.fixture;
    const source = root.querySelector("button");
    source.style.cssText = "position:absolute;left:20px;top:64px;width:180px;height:88px;border-radius:3px";
    const clip = attachRoundedClip(source, {
      cornerRadii: { topLeading: 30, bottomLeading: 7, bottomTrailing: 14 }, layoutDirection: "rightToLeft",
    });
    const read = () => ({ clip: getComputedStyle(detail).clipPath,
      width: detail.getBoundingClientRect().width, local: detail.offsetWidth });
    const finish = () => { for (const effect of document.getAnimations()) effect.finish(); };
    const opening = stack.push(detail, { source });
    detail.getAnimations()[0].currentTime = 0;
    const initial = read();
    finish();
    await opening;
    clip.update({ cornerRadii: { topLeading: 12, topTrailing: 4, bottomTrailing: 24 } });
    const closing = stack.pop();
    finish();
    const updated = read();
    await closing;
    const again = stack.push(detail, { source, sourceRadius: 0 });
    detail.getAnimations()[0].currentTime = 0;
    const square = read();
    finish();
    await again;
    clip.dispose();
    stack.dispose();
    return { initial, updated, square };
  });
  for (const frame of Object.values(result)) assert.ok(Math.abs(frame.width - 180) < .1);
  checkZoomCorners(result.initial, 180, [0, 30, 7, 14]);
  checkZoomCorners(result.updated, 180, [12, 4, 24, 0]);
  checkZoomCorners(result.square, 180, [0, 0, 0, 0]);
});

test("tab view reverses a fade, then restores the original markup on disposal", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { attachTabView } = await import("/dist/index.js");
    const root = document.querySelector("#root");
    root.innerHTML = '<button aria-current="page">First</button><button>Second</button><div>One</div><div hidden>Two</div><span style="translate:2px"></span>';
    const [first, second, one, two, indicator] = root.children;
    const tabs = [{ button: first, panel: one }, { button: second, panel: two }];
    const binding = attachTabView({ tabs, indicator });
    binding.select(1);
    const [fade] = two.getAnimations();
    fade.pause();
    await fade.ready;
    fade.currentTime = 40;
    const before = Number(getComputedStyle(two).opacity);
    binding.select(0);
    const after = Number(getComputedStyle(two).opacity);
    const interim = [one.inert, two.inert];
    binding.dispose();
    second.click();
    return { before, after, interim, restored: [first.getAttribute("aria-current"), second.getAttribute("aria-current"),
      one.hidden, two.hidden, one.inert, two.inert, indicator.style.translate, document.getAnimations().length] };
  });
  assert.ok(result.before > 0 && result.before < 1);
  assert.ok(Math.abs(result.after - result.before) < .002);
  assert.deepEqual(result.interim, [false, true]);
  assert.deepEqual(result.restored, ["page", null, false, true, false, false, "2px", 0]);
});
