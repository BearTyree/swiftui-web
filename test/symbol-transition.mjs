import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright";
import { startMusic } from "../tools/music.mjs";

let browser, server, origin;
before(async () => {
  server = await startMusic(0);
  origin = "http://127.0.0.1:" + server.address().port;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t, music = false) {
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(5000);
  if (music) {
    await page.goto(origin);
    await page.locator("#heroHeart svg").waitFor();
    return page;
  }
  await page.route("**/symbols.html", route => route.fulfill({
    contentType: "text/html", body: '<!DOCTYPE html><div id="host"></div>',
  }));
  await page.goto(origin + "/symbols.html");
  await page.evaluate(async () => {
    const { SymbolImage, symbolTransition, Spring } = await import("/dist/index.js");
    const root = document.getElementById("host").attachShadow({ mode: "closed" });
    const button = document.createElement("button");
    button.append("Caption");
    root.append(button);
    const parts = {
      circle: { cx: 12, cy: 12, r: 9 }, rect: { x: 3, y: 3, width: 18, height: 18 }, path: { d: "M3 3L21 21" },
    };
    const drawing = (shape, label) => SymbolImage([{ shape, attributes: { id: "symbol-part", ...parts[shape] } }], 36, label);
    const change = (shape, label, options) => symbolTransition(button, drawing(shape, label), options);
    const effects = () => button.getAnimations({ subtree: true });
    function sample(time) {
      for (const effect of effects()) { effect.pause(); effect.currentTime = time; }
      return [...button.querySelectorAll("g")].map(group => {
        const style = getComputedStyle(group);
        return { shape: group.firstChild.localName, opacity: +style.opacity, scale: new DOMMatrix(style.transform).a };
      });
    }
    change("circle", "Circle");
    Object.assign(window, { root, button, change, sample, effects, slow: { spring: Spring.bouncy({ duration: 1 }) } });
  });
  return page;
}

test("symbol replacement preserves layout and accessible content and reverses from the visible frame", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    button.focus();
    const width = button.offsetWidth;
    const first = change("rect", "Square");
    const middle = sample(45);
    const joined = first === change("rect", "Rectangle");
    const svg = button.firstChild;
    const during = {
      joined, focused: root.activeElement === button, stable: button.offsetWidth === width,
      count: button.querySelectorAll("svg").length, name: svg.getAttribute("aria-label"),
      role: svg.getAttribute("role"), hidden: svg.querySelectorAll('g[aria-hidden=true]').length,
      caption: button.textContent, escaped: document.querySelectorAll("g,svg").length,
    };
    const second = change("circle");
    const reversed = sample(0);
    const next = sample(5);
    for (const effect of effects()) effect.finish();
    const results = await Promise.all([first, second]);
    const final = button.firstChild;
    await change("circle");
    return { middle, reversed, next, during, results, final: {
      same: button.firstChild === final, effects: effects().length, shape: final.firstChild.localName,
      count: final.childElementCount, hidden: final.getAttribute("aria-hidden"), role: final.getAttribute("role"),
    } };
  });
  assert.deepEqual(result.during, { joined: true, focused: true, stable: true, count: 1,
    name: "Rectangle", role: "img", hidden: 1, caption: "Caption", escaped: 0 });
  assert.deepEqual(result.results, ["interrupted", "finished"]);
  assert.deepEqual(result.final, { same: true, effects: 0, shape: "circle", count: 1, hidden: "true", role: null });
  assert.equal(result.middle.length, 2);
  for (const [i, part] of result.middle.entries()) {
    assert.ok(part.opacity > 0 && part.opacity < 1 && part.scale < 1, JSON.stringify(result));
    assert.equal(part.shape, result.reversed[i].shape);
    for (const key of ["opacity", "scale"]) {
      assert.ok(Math.abs(part[key] - result.reversed[i][key]) < .003, JSON.stringify(result));
      assert.ok((result.next[i][key] - part[key]) * (i ? 1 : -1) > 0, JSON.stringify(result));
    }
  }
});

test("a third drawing preserves both visible shapes and leaves one live SVG identity", async t => {
  const page = await fixture(t);
  const state = await page.evaluate(async () => {
    const a = change("rect", "Square");
    sample(45);
    const b = change("path", "Line");
    const middle = sample(25);
    const c = change("circle", "Circle");
    const reversed = sample(0);
    const ids = root.querySelectorAll("#symbol-part").length;
    const settled = change("circle", "Done", { accessibilityReduceMotion: true });
    return { ids, middle, reversed, name: button.firstChild.getAttribute("aria-label"),
      children: button.firstChild.childElementCount, effects: effects().length,
      results: await Promise.all([a, b, c, settled]) };
  });
  assert.equal(state.ids, 1);
  assert.deepEqual(state.results, ["interrupted", "interrupted", "interrupted", "finished"]);
  assert.deepEqual([state.name, state.children, state.effects], ["Done", 1, 0]);
  assert.deepEqual(state.reversed.map(p => p.shape), ["circle", "rect", "path"]);
  for (const [i, part] of state.middle.entries()) {
    for (const key of ["scale", "opacity"]) assert.ok(Math.abs(part[key] - state.reversed[i][key]) < .003);
  }
});

test("replacement bounces once visible, opacity stays full size and cancellation removes both effects", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const first = change("rect");
    const bounce = sample(170)[1];
    effects()[0].cancel();
    const cancelled = await first;
    const clean = [effects().length, button.querySelectorAll("g").length];
    const second = change("circle", undefined, { type: "opacity" });
    const fade = sample(48);
    for (const effect of effects()) effect.finish();
    return { bounce, cancelled, clean, fade, done: await second };
  });
  assert.ok(result.bounce.scale > 1.025 && result.bounce.opacity > .95, JSON.stringify(result));
  assert.equal(result.cancelled, "interrupted");
  assert.deepEqual(result.clean, [0, 0]);
  assert.ok(result.fade.every(p => p.scale === 1 && p.opacity > 0 && p.opacity < 1));
  assert.equal(result.done, "finished");
});

test("live reduced motion settles replacement, and subsequent changes commit synchronously", async t => {
  const page = await fixture(t);
  assert.equal(await page.evaluate(() => {
    window.done = change("rect", "Square", slow);
    return sample(60).length;
  }), 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !effects().length);
  assert.deepEqual(await page.evaluate(async () => {
    const settled = await window.done;
    change("circle");
    const reduced = button.firstChild.firstChild.localName;
    const override = change("rect", undefined, { accessibilityReduceMotion: false });
    const moving = sample(50).length;
    button.replaceChildren();
    change("circle", "New render");
    return [settled, reduced, moving, await override, button.firstChild.getAttribute("aria-label"), effects().length];
  }), ["finished", "circle", 2, "interrupted", "New render", 0]);
});

test("Coda animates the actual heart and play controls without replacing glass or captions", async t => {
  const page = await fixture(t, true);
  const state = await page.evaluate(async () => {
    const heart = document.querySelector("#heroHeart");
    const glass = heart.querySelector("[data-view=GlassSurface]");
    const featured = document.querySelector("#featuredPlay");
    const play = document.querySelector("#mini-play");
    const audio = document.querySelector("#audio");
    const toggle = event => new Promise(resolve => {
      audio.addEventListener(event, () => resolve(), { once: true });
      play.click();
    });
    heart.click();
    await toggle("play");
    const inspect = view => [view.querySelectorAll("svg[data-view=SymbolImage]").length,
      view.querySelectorAll("svg g").length, view.querySelector("svg").getAttribute("aria-hidden")];
    const changing = [heart, featured, play].map(inspect);
    const labels = [heart.ariaPressed, heart.ariaLabel, featured.textContent, play.ariaLabel];
    await toggle("pause");
    return { changing, labels, paused: [featured.textContent, play.ariaLabel], glass: !!glass && heart.contains(glass) };
  });
  assert.deepEqual(state.changing, Array(3).fill([1, 2, "true"]));
  assert.deepEqual(state.labels, ["true", "Unfavorite Low Tide", "Pause", "Pause"]);
  assert.deepEqual(state.paused, ["Play", "Play"]);
  assert.equal(state.glass, true);
});
