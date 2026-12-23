import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

async function fixture(t) {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType:"text/html", body:"<!doctype html><body></body>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(() => {
    window.settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.clip = node => getComputedStyle(node).clipPath;
  });
  return page;
}

test("mounted views round by default and distinguish capsules, circles and circular corners", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Button, Group, mountView } = await import("/dist/index.js");
    const style = "width:120px;height:40px";
    const button = Button({ style }, "Play");
    const pill = Group({ style:style + ";border-radius:50%" });
    const reference = Group({ style, cornerRadius:20 });
    const circular = Button({ style, cornerRadius:12, cornerStyle:"circular" }, "Cancel");
    const screen = mountView(document.body, button, pill, reference, circular);
    await settle();
    const segments = (clip(button).match(/C/gi) || []).length;
    const capsule = clip(pill) !== "none" && clip(pill) === clip(reference);
    const optOut = [clip(circular), getComputedStyle(circular).borderTopLeftRadius];
    pill.style.width = "40px";
    await settle();
    const circle = clip(pill);
    pill.style.height = "120px";
    await settle();
    const portrait = (clip(pill).match(/C/gi) || []).length;
    screen.dispose();
    return { segments, capsule, optOut, circle, portrait };
  });
  assert.deepEqual(result, { segments:12, capsule:true, optOut:["none","12px"], circle:"none", portrait:12 });
});

test("a class or CSS variable on a plain ancestor updates initially square descendants", async t => {
  const page = await fixture(t);
  const states = await page.evaluate(async () => {
    const { Group, mountView } = await import("/dist/index.js");
    const css = document.createElement("style");
    css.textContent = ".rounded .tile { border-radius:var(--radius, 17px) }";
    document.head.append(css);
    const child = Group({ class:"tile", style:"width:120px;height:40px" });
    const screen = mountView(document.body, Group({},child));
    await settle();
    const start = clip(child);
    document.body.classList.add("rounded");
    await settle();
    const rounded = clip(child);
    document.body.style.setProperty("--radius","6px");
    await settle();
    const smaller = clip(child);
    document.body.classList.remove("rounded");
    await settle();
    const end = clip(child);
    screen.dispose();
    return [start, (rounded.match(/C/gi) || []).length, smaller !== "none" && smaller !== rounded, end];
  });
  assert.deepEqual(states, ["none",12,true,"none"]);
});

test("late views in a shadow tree keep modifiers across moves and release them on removal", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Button, Group, clipShape, glassEffect, mountView } = await import("/dist/index.js");
    const root = document.body.attachShadow({mode:"open"});
    const left = Group(), right = Group();
    const screen = mountView(root, Group({},left,right));
    const style = "width:120px;height:40px";
    const plain = Button({ style, cornerRadius:12 }, "Plain");
    const glass = glassEffect(Button({ style, cornerRadius:12 }, "Glass"), { artwork:false });
    const custom = clipShape(Button({ style }, "Custom"), { cornerRadius:6 });
    left.append(plain,glass,custom);
    await settle();
    const surface = () => glass.querySelector("[data-view=GlassSurface]");
    const paint = surface();
    const automatic = (clip(plain).match(/C/gi) || []).length;
    const sameRadius = !!paint && clip(paint) === clip(plain) && clip(glass) === "none";
    const explicit = clip(custom) !== "none" && clip(custom) !== clip(plain);
    right.append(plain,glass,custom);
    await settle();
    const preserved = !!paint && surface() === paint && glass.querySelectorAll("[data-view=GlassSurface]").length === 1;
    right.replaceChildren();
    await settle();
    const released = !surface() && !glass.hasAttribute("data-glass") && !custom.style.clipPath &&
      !plain.style.getPropertyValue("--ui-auto-clip") && !plain.hasAttribute("data-ui-rounded");
    screen.dispose();
    return { automatic, sameRadius, explicit, preserved, released, remaining:root.childElementCount };
  });
  assert.deepEqual(result, { automatic:12, sameRadius:true, explicit:true, preserved:true, released:true, remaining:0 });
});

test("inline badges and descendant hover and selection styles acquire real contours", async t => {
  const page = await fixture(t);
  await page.addStyleTag({ content: `
    .badge { padding:4px 10px; background:orange; border-radius:8px }
    .row { width:200px; padding:10px }
    .tile { width:80px; height:40px }
    .row:hover .tile { border-radius:9px }
    .row[data-active] .tile { border-radius:14px 6px 10px 8px }
  ` });
  await page.mouse.move(450,350);
  await page.evaluate(async () => {
    const { Text, Label, Group, mountView } = await import("/dist/index.js");
    mountView(document.body, Group({ class:"row" },Text({ class:"badge" },"New"),
      Label({ class:"badge" },"Track"),Group({ class:"tile" })));
    await settle();
  });
  const badges = await page.locator(".badge").evaluateAll(nodes =>
    nodes.map(el=>[getComputedStyle(el).display,(clip(el).match(/C/gi) || []).length]));
  assert.deepEqual(badges,[["inline-block",12],["inline-block",12]]);
  const tile = () => page.locator(".tile").evaluate(async el => { await settle(); return clip(el); });
  assert.equal(await tile(),"none");
  const row = page.locator(".row");
  await row.hover({position:{x:2,y:2}});
  const hovered = await tile();
  assert.equal((hovered.match(/C/gi) || []).length,12);
  await row.evaluate(el=>el.toggleAttribute("data-active",true));
  const active = await tile();
  assert.notEqual(active,hovered);
  assert.equal((active.match(/C/gi) || []).length,12);
  await page.mouse.move(450,350);
  await row.evaluate(el=>el.removeAttribute("data-active"));
  assert.equal(await tile(),"none");
});

test("the automatic contour tracks a CSS radius transition at intermediate frames", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Group, mountView } = await import("/dist/index.js");
    const style = "width:120px;height:52px";
    const animated = Group({ style:style + ";border-radius:4px;transition:border-radius 1s linear" });
    const reference = Group({ style, cornerRadius:12 });
    const screen = mountView(document.body,animated,reference);
    await settle();
    const start = clip(animated);
    animated.style.borderRadius = "20px";
    const transitions = animated.getAnimations();
    for (const animation of transitions) {
      animation.pause();
      animation.currentTime = 500;
    }
    await settle();
    await settle();
    const midway = clip(animated);
    for (const animation of transitions) animation.finish();
    await settle();
    const end = clip(animated);
    const same = midway === clip(reference);
    screen.dispose();
    return {same, states:new Set([start,midway,end]).size, clipped:![start,midway,end].includes("none")};
  });
  assert.deepEqual(result,{same:true,states:3,clipped:true});
});
