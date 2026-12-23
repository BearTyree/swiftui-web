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
  t.after(() => page.close());
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html>
      <style>body { margin:0 } .row { display:block; width:200px; height:40px; padding:0; border:0 }</style>
      <main></main>` });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType: "text/javascript", path: fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { withAnimation, captureAnimation, Animation, Transition } = await import("/dist/animation.js");
    Object.assign(window, {
      withAnimation, captureAnimation, Transition, slow: Animation.smooth({ duration: 1 }),
      list: document.querySelector("main"),
      row(key, transition) {
        const view = document.createElement("div");
        view.className = "row";
        view.dataset.animationId = key;
        if (transition) view.dataset.transition = transition;
        return view;
      },
      layers: () => [...document.querySelectorAll("[data-ui-transition-outgoing]")],
      sample(view, time) {
        const [effect] = view.getAnimations();
        effect.pause();
        effect.currentTime = time;
        const box = view.getBoundingClientRect();
        return { top: box.top, left: box.left, opacity: +getComputedStyle(view).opacity };
      },
    });
  });
  return page;
}

test("removed nested rows leave a single inert visual copy in their dialog, then clean up", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.append(list);
    const item = row("old"), nested = row("child"), sibling = row("stays");
    item.id = "old";
    item.style.opacity = ".6";
    item.innerHTML = '<button autofocus id="play" name="play" data-action="play">Play</button>' +
      '<span data-view="GlassSurface"><canvas data-view="ArtworkBackdrop"></canvas></span>';
    item.append(nested);
    const focus = document.createElement("button");
    sibling.append(focus);
    list.append(item, sibling);
    dialog.showModal();
    const start = item.getBoundingClientRect();
    const done = withAnimation(list, () => { item.remove(); focus.focus(); }, slow);
    const [copy] = layers();
    const state = sample(copy, 0);
    copy.querySelector("button").focus();
    const during = {
      inDialog: copy.parentNode === dialog, count: layers().length, rows: list.childElementCount, connected: item.isConnected,
      inert: copy.inert, hidden: copy.getAttribute("aria-hidden"), focus: document.activeElement === focus,
      duplicate: !!dialog.querySelector("#old,#play,[name=play],[autofocus],[data-action=play],[data-view],canvas"),
      identities: dialog.querySelectorAll("[data-animation-id]").length,
      positioned: Math.abs(start.left - state.left) < 1 && Math.abs(start.top - state.top) < 1,
      opacity: state.opacity, pointer: getComputedStyle(copy).pointerEvents,
    };
    for (const effect of dialog.getAnimations({ subtree: true })) effect.finish();
    return { during, result: await done, remaining: layers().length };
  });
  assert.deepEqual(result, { during: {
    inDialog: true, count: 1, rows: 1, connected: false, inert: true, hidden: "true", focus: true,
    duplicate: false, identities: 1, positioned: true, opacity: .6, pointer: "none",
  }, result: "finished", remaining: 0 });
});

test("reversing an entrance and a removal preserves the presented geometry, opacity and direction", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const view = row("track", Transition.move("bottom"));
    const entrance = withAnimation(list, () => list.append(view), slow);
    const arriving = sample(view, 100);
    const removal = withAnimation(list, () => view.remove(), slow);
    const [copy] = layers();
    const reversed = sample(copy, 0), momentum = sample(copy, 8), leaving = sample(copy, 400);
    const replacement = row("track", Transition.move("bottom"));
    const returned = withAnimation(list, () => list.append(replacement), slow);
    const reentered = sample(replacement, 0), continued = sample(replacement, 8);
    const count = layers().length;
    replacement.getAnimations()[0].finish();
    const results = await Promise.all([entrance, removal, returned]);
    return { arriving, reversed, momentum, leaving, reentered, continued, count, results };
  });
  for (const [a,b] of [[result.arriving, result.reversed], [result.leaving, result.reentered]]) {
    assert.ok(Math.abs(a.top - b.top) < .25, JSON.stringify(result));
    assert.ok(Math.abs(a.opacity - b.opacity) < .01, JSON.stringify(result));
  }
  assert.ok(result.momentum.top < result.reversed.top);
  assert.ok(result.continued.top > result.reentered.top);
  assert.equal(result.count, 0);
  assert.deepEqual(result.results, ["interrupted", "interrupted", "finished"]);
});

test("overlapping exits remain independent and a preference change releases every layer", async t => {
  const page = await fixture(t);
  const count = await page.evaluate(() => {
    const first = row("one"), second = row("two");
    list.append(first, second);
    const a = withAnimation(list, () => first.remove(), slow);
    const b = withAnimation(list, () => second.remove(), slow);
    window.done = Promise.all([a, b]);
    for (const layer of layers()) sample(layer, 50);
    return layers().length;
  });
  assert.equal(count, 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !layers().length, undefined, { timeout: 3000 });
  const result = await page.evaluate(async () => {
    const item = row("instant", Transition.scale);
    await withAnimation(list, () => list.append(item));
    const effects = item.getAnimations().length;
    await withAnimation(list, () => item.remove());
    return { results: await done, effects, layers: layers().length };
  });
  assert.deepEqual(result, { results: ["interrupted", "finished"], effects: 0, layers: 0 });
});

test("child scope ignores scroll drift, renderer children and nested keys, and respects RTL", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    list.style.cssText = "height:60px;overflow:auto;direction:rtl";
    const first = row("one"), second = row("two"), renderer = row("two");
    renderer.dataset.view = "GlassSurface";
    first.append(row("two"));
    list.append(first, second, renderer);
    const capture = captureAnimation(list, { ...slow, scope: "children" });
    list.scrollTop = 20;
    list.style.marginTop = "25px";
    const item = row("three", Transition.move("leading"));
    list.append(item);
    const done = capture.commit();
    const applied = [first, second, renderer, item].map(view => view.getAnimations().length);
    const left = sample(item, 0).left - list.getBoundingClientRect().right + 200;
    capture.cancel();
    return { applied, left, result: await done };
  });
  assert.deepEqual(result.applied, [0, 0, 0, 1]);
  assert.ok(Math.abs(result.left - 200) < 1);
  assert.equal(result.result, "interrupted");
});

test("a failing effect and cancellation both dispose of partial outgoing layers", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const views = [row("one"), row("two")];
    list.append(...views);
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(...args) {
      if (layers().length === 2) throw new Error("unavailable");
      return animate.apply(this, args);
    };
    let message;
    try { await withAnimation(list, () => list.replaceChildren(), slow); }
    catch (error) { message = error.message; }
    Element.prototype.animate = animate;
    const remaining = layers().length;
    list.append(...views);
    const capture = captureAnimation(list, slow);
    list.replaceChildren();
    const done = capture.commit();
    const during = layers().length;
    capture.cancel();
    return { message, remaining, during, after: layers().length, result: await done };
  });
  assert.deepEqual(result, { message: "unavailable", remaining: 0, during: 2, after: 0, result: "interrupted" });
});

test("mounted glass controls release their real renderer and do not remount during an exit", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Button, Group, glassEffect, mountView } = await import("/dist/views.js");
    let created = 0;
    customElements.define("custom-label", class extends HTMLElement { constructor() { super(); created++; } });
    const control = glassEffect(Button({ animationId: "play", style: "width:120px;height:44px" },
      "Play", document.createElement("custom-label")), { artwork: false });
    const stack = Group({}, control);
    const mounted = mountView(list, stack);
    const renderers = () => document.querySelectorAll("[data-view=GlassSurface]").length;
    const initial = renderers();
    const a = captureAnimation(stack, slow), b = captureAnimation(stack, slow);
    control.remove();
    const first = a.commit();
    await b.commit();
    await Promise.resolve();
    const during = {
      layers: layers().length, renderers: renderers(), created,
      released: !control.hasAttribute("data-glass") && !control.querySelector("[data-view=GlassSurface]"),
      label: layers()[0]?.textContent, duplicateControl: !!document.querySelector("[data-view=Button]"),
    };
    a.cancel();
    mounted.dispose();
    return { initial, during, result: await first, layers: layers().length };
  });
  assert.deepEqual(result, {
    initial: 1, during: { layers: 1, renderers: 0, created: 1, released: true, label: "Play", duplicateControl: false },
    result: "interrupted", layers: 0,
  });
});

test("a long-lived capture settles stale entrance samples and ignores a detached host", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const item = row("one", Transition.move("bottom"));
    const done = withAnimation(list, () => list.append(item), slow);
    sample(item, 100);
    const capture = captureAnimation(list, slow);
    item.getAnimations()[0].finish();
    await done;
    const other = row("two");
    list.append(other);
    const next = capture.commit();
    const state = [item.getAnimations().length, other.getAnimations().length];
    capture.cancel();
    await next;
    const pending = captureAnimation(list, slow);
    list.remove();
    list.replaceChildren();
    const disposed = await pending.commit();
    return { state, disposed, remaining: layers().length };
  });
  assert.deepEqual(result, { state: [0, 1], disposed: "finished", remaining: 0 });
});

test("DOM stacks and List share the declarative animation lifecycle with framework views", async t => {
  const page = await fixture(t);
  const results = await page.evaluate(async () => {
    const { VStack, HStack, List, Grid, Text, mountView } = await import("/dist/index.js");
    const results = [];
    for (const create of [VStack,HStack,Grid,List]) {
      const host = create({ animation: slow }, Text({animationId:"old",class:"row"},"Old"));
      const screen = mountView(list,host);
      const item = Text({animationId:"new",transition:Transition.scale,class:"row"},"New");
      host.replaceChildren(item);
      await Promise.resolve();
      const result = {
        entered:item.getAnimations().length, exits:layers().length,
        transition:item.dataset.transition, key:item.dataset.animationId,
        leaked:host.hasAttribute("animation"),
      };
      screen.dispose();
      await Promise.resolve();
      results.push({...result, left:layers().length + item.getAnimations().length});
    }
    return results;
  });
  assert.deepEqual(results,Array(4).fill({entered:1,exits:1,transition:"scale",key:"new",leaked:false,left:0}));
});
