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

test("a focused image lifts without clipping its shadow or moving its button", async t => {
  const page = await fixture(t);
  page.setDefaultTimeout(5000);
  await page.evaluate(async () => {
    const { Button, Group, focusLift, mountView } = await import("/dist/index.js");
    const face = Group({id:"face", cornerRadius:16, style:"position:absolute;inset:0"});
    const surface = focusLift(Group({id:"art",style:"position:relative;width:240px;height:135px"},face));
    window.screenMount = mountView(document.body,Button({cornerRadius:0},surface));
    await settle();
  });
  // WebKit skips buttons in its default tab sequence. Model the arrow-key
  // focus transfer that a remote-controlled collection performs.
  await page.keyboard.press("ArrowDown");
  await page.locator("button").focus();
  await page.waitForFunction(() => {
    const art = document.querySelector("#art");
    return art.getBoundingClientRect().width > 250 && getComputedStyle(art).filter.includes("drop-shadow");
  });
  assert.deepEqual(await page.evaluate(() => {
    const button = document.querySelector("button");
    return [button.offsetWidth,clip(button),getComputedStyle(button).outlineStyle,
      clip(document.querySelector("#face")).startsWith("path(")];
  }),[240,"none","none",true]);
  await page.evaluate(() => {
    const art = document.querySelector("#art");
    const face = document.querySelector("#face");
    window.highlightX = () => new DOMMatrix(getComputedStyle(face,"::after").transform).m41;
    // Sample on both sides of the reset within the same event, independent of frame rate.
    art.addEventListener("pointerleave", () => window.beforeLeave = highlightX(), {capture:true,once:true});
    art.addEventListener("pointerleave", () => window.afterLeave = highlightX(), {once:true});
  });
  await page.mouse.move(205,45);
  await page.waitForFunction(() => highlightX() > 30 && document.getAnimations().length === 0);
  // A fast reversal must follow the pointer over successive frames. The
  // first frame may hold its position, even on a slow browser.
  const follow = await page.evaluate(async () => {
    const art = document.querySelector("#art");
    const target = (clientX) => art.dispatchEvent(new PointerEvent("pointermove", {
      clientX, clientY:45, pointerType:"mouse", isPrimary:true,
    }));
    const start = highlightX();
    target(25);
    await new Promise(requestAnimationFrame);
    const first = highlightX();
    target(205);
    return {start,first};
  });
  assert(follow.first > 0 && follow.first <= follow.start + 10, JSON.stringify(follow));
  await page.waitForFunction(() => highlightX() > 50);
  await page.mouse.move(310,45);
  const [before, after] = await page.evaluate(() => [window.beforeLeave,window.afterLeave]);
  assert(before > 30 && Math.abs(before - after) < 1, `highlight jumped from ${before} to ${after}`);
  await page.waitForFunction(() => Math.abs(highlightX()) < .1);
  await page.mouse.move(205,45);
  await page.waitForFunction(() => +document.querySelector("#art").style.getPropertyValue("--ui-lift-x") > .3);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.waitForFunction(() => {
    const art = document.querySelector("#art");
    return !art.style.getPropertyValue("--ui-lift-x") && getComputedStyle(art).transform === "none"
      && getComputedStyle(art).filter.includes("drop-shadow");
  });
  await page.evaluate(() => window.screenMount.dispose());
});

test("the optional glass edge follows the face without tinting its interior", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Button, Group, focusLift, mountView } = await import("/dist/index.js");
    const face = Group({style:"position:absolute;inset:0;border-radius:16px"});
    const surface = focusLift(Group({style:"position:relative;width:240px;height:135px"},face),
      {glassEdge:true});
    const screen = mountView(document.body, Button({cornerRadius:0},surface));
    await settle();
    const edge = face.querySelector("[data-ui-artwork-edge]");
    const rim = () => getComputedStyle(edge,"::after").clipPath;
    const first = rim();
    const clear = getComputedStyle(edge).backgroundColor === "rgba(0, 0, 0, 0)" &&
      getComputedStyle(edge).pointerEvents === "none";
    surface.style.width = "320px";
    face.style.borderRadius = "22px";
    await settle();
    const resized = clip(edge) === clip(face) && rim() !== first;
    screen.dispose();
    return [first.startsWith("path(evenodd"),clear,resized,!face.contains(edge)];
  });
  assert.deepEqual(result,[true,true,true,true]);
});

test("artworkEdge follows a resizing container without a focus lift or a second hit target", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Group, artworkEdge, mountView } = await import("/dist/index.js");
    const face = artworkEdge(Group({style:"width:200px;height:120px;border-radius:8px 12px 16px 4px"}));
    const screen = mountView(document.body,face);
    await settle();
    const edge = face.querySelector('[data-view="ArtworkEdge"]');
    const first = clip(edge);
    const rim = getComputedStyle(edge,"::after").clipPath;
    const hit = getComputedStyle(edge).pointerEvents;
    face.style.width = "250px";
    await settle();
    const follows = clip(edge) === clip(face) && first !== clip(edge);
    screen.dispose();
    return [rim.startsWith("path(evenodd"),hit,follows,!face.contains(edge)];
  });
  assert.deepEqual(result,[true,"none",true,true]);
});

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
