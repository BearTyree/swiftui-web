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
    : await chromium.launch(existsSync(chrome) ? {channel:"chrome"} : {});
});
after(() => browser?.close());

async function fixture(t) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror",error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors,[]); });
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"});
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({contentType:"text/javascript",path:fileURLToPath(new URL(".." + path, import.meta.url))});
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { roundedRectangle, unevenRoundedRectangle, attachGlassSurface } = await import("/dist/index.js");
    window.bind = attachGlassSurface;
    window.settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.layer = el => el.querySelector('[data-view="GlassSurface"]');
    window.matches = (el,cornerRadius,width = 120,height = 52,style = "continuous") => {
      const uneven = Array.isArray(cornerRadius);
      const path = uneven ? unevenRoundedRectangle : roundedRectangle;
      const shape = uneven ? {width,height,style,cornerRadii:{
        topLeading:cornerRadius[0],topTrailing:cornerRadius[1],bottomTrailing:cornerRadius[2],bottomLeading:cornerRadius[3],
      }} : {width,height,cornerRadius,style};
      const paint = layer(el);
      const css = document.createElement("div").style;
      css.clipPath = path(shape).clipPath;
      const inner = path({...shape,inset:.75}).svgPath;
      const corners = Object.values(uneven ? shape.cornerRadii : Array(4).fill(cornerRadius));
      const computed = getComputedStyle(paint);
      const bounds = [computed.borderTopLeftRadius, computed.borderTopRightRadius,
        computed.borderBottomRightRadius, computed.borderBottomLeftRadius];
      return bounds.every((r,i) => Math.abs(parseFloat(r) - corners[i]) < .01) &&
        paint.style.clipPath === css.clipPath &&
        paint.style.getPropertyValue("--ui-glass-rim").includes(inner);
    };
  });
  return page;
}

test("a CSS radius updates the glass contour, rim and displacement map in place", async t => {
  const page = await fixture(t);
  await page.addStyleTag({content:".large .tile { border-radius:var(--rounding,18px) } .tile { border-radius:8px }"});
  const result = await page.evaluate(async () => {
    const el = document.createElement("div");
    el.className = "tile";
    el.style.cssText = "width:120px;height:52px";
    document.body.append(el);
    const glass = bind(el,{artwork:false});
    await settle();
    const paint = layer(el);
    const image = document.querySelector("feImage");
    const initial = image?.getAttribute("href");
    const start = matches(el,8);
    document.body.classList.add("large");
    await settle();
    const changed = matches(el,18);
    const remapped = !image || (image === document.querySelector("feImage") && initial !== image.getAttribute("href"));
    document.body.style.setProperty("--rounding","25%");
    await settle();
    const percent = matches(el,13);
    el.style.height = "40px";
    await settle();
    const resized = matches(el,10,120,40);
    el.style.borderRadius = "0";
    await settle();
    const square = matches(el,0,120,40);
    const stable = paint === layer(el) && getComputedStyle(el).clipPath === "none";
    glass.dispose();
    await settle();
    return {start,changed,remapped,percent,resized,square,stable,
      disposed:!layer(el) && !document.querySelector("feImage") && !el.hasAttribute("data-glass")};
  });
  assert.deepEqual(result,{start:true,changed:true,remapped:true,percent:true,resized:true,square:true,stable:true,disposed:true});
});

test("an individual corner can animate, resize and hand the contour back to a uniform glass radius", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const {unionContour} = await import("/dist/group-optics.js");
    const el = document.createElement("div");
    el.style.cssText = "width:120px;height:52px;border-radius:8px 4px 25% 0;transition:border-top-right-radius 1s linear";
    document.body.append(el);
    const glass = bind(el,{artwork:false,cornerStyle:"circular"});
    await settle();
    const initial = matches(el,[8,4,13,0],120,52,"circular") && el.dataset.uiCornerStyle === "circular";
    const contour = unionContour(el);
    const image = document.querySelector("feImage");
    const map = image?.getAttribute("href");
    el.style.borderTopRightRadius = "24px";
    const transitions = el.getAnimations();
    for (const transition of transitions) { transition.pause(); transition.currentTime = 500; }
    await settle();
    await settle();
    const middle = matches(el,[8,14,13,0],120,52,"circular");
    const updated = !!contour && unionContour(el) !== contour && (!image || image.getAttribute("href") !== map);
    for (const transition of transitions) transition.finish();
    await settle();
    el.style.transition = "none";
    el.style.height = "40px";
    await settle();
    const resized = matches(el,[8,24,10,0],120,40,"circular");
    el.style.borderRadius = "8px";
    await settle();
    const reset = matches(el,8,120,40,"circular") && !unionContour(el);
    el.style.borderBottomLeftRadius = "19px";
    await settle();
    const bottom = matches(el,[8,8,8,19],120,40,"circular") && !!unionContour(el);
    glass.dispose();
    const released = !unionContour(el) && !el.dataset.uiCornerStyle;
    const fixed = bind(el,{artwork:false,radius:11});
    await settle();
    const override = matches(el,11,120,40) && !unionContour(el);
    fixed.dispose();
    return {initial,middle,updated,resized,reset,bottom,released,override};
  });
  assert.deepEqual(result,{initial:true,middle:true,updated:true,resized:true,reset:true,bottom:true,released:true,override:true});
});

test("glass tracks an intermediate CSS transition and ignores unrelated transforms", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const el = document.createElement("div");
    el.style.cssText = "width:120px;height:52px;border-radius:8px;transition:border-radius 1s linear";
    document.body.append(el);
    const glass = bind(el,{artwork:false});
    await settle();
    const paint = layer(el);
    let layoutReads = 0, nodesChanged = 0;
    for (const node of [el,paint]) for (const property of ["offsetWidth","offsetHeight"]) {
      const getter = Object.getOwnPropertyDescriptor(HTMLElement.prototype,property).get;
      Object.defineProperty(node,property,{get() { layoutReads++; return getter.call(node); }});
    }
    for (const node of [el,paint]) {
      const read = node.getBoundingClientRect;
      node.getBoundingClientRect = () => { layoutReads++; return read.call(node); };
    }
    const observer = new MutationObserver(records => { nodesChanged += records.length; });
    observer.observe(document.body,{subtree:true,childList:true});
    el.style.borderRadius = "18px";
    const transitions = el.getAnimations();
    for (const transition of transitions) {
      transition.pause();
      transition.currentTime = 500;
    }
    await settle();
    await settle();
    const middle = matches(el,13);
    for (const transition of transitions) transition.finish();
    await settle();
    const end = matches(el,18);
    const prior = paint.style.cssText;
    el.style.transform = "translateX(42px) scale(1.15)";
    await settle();
    const unchanged = paint.style.cssText === prior;
    observer.disconnect();
    glass.dispose();
    return {middle,end,unchanged,layoutReads,nodesChanged};
  });
  assert.deepEqual(result,{middle:true,end:true,unchanged:true,layoutReads:0,nodesChanged:0});
});

test("glass follows CSS inherited across a shadow boundary and restores authored corners", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({mode:"open"});
    const el = document.createElement("div");
    el.style.cssText = "width:120px;height:52px;border-radius:var(--radius,8px)";
    root.append(el);
    const glass = bind(el,{artwork:false});
    await settle();
    const initial = matches(el,8);
    document.body.style.setProperty("--radius","calc(25% + 5px)");
    await settle();
    const inherited = matches(el,18);
    glass.dispose();
    el.style.removeProperty("border-radius");
    el.style.setProperty("border-top-left-radius","19px","important");
    const fixed = bind(el,{artwork:false,radius:11});
    await settle();
    const wins = matches(el,11) && getComputedStyle(el).borderTopLeftRadius === "11px";
    fixed.dispose();
    const restored = el.style.borderTopLeftRadius === "19px" && !el.style.borderBottomRightRadius &&
      el.style.getPropertyPriority("border-top-left-radius") === "important";
    return {initial,inherited,wins,restored,removed:root.children.length === 1};
  });
  assert.deepEqual(result,{initial:true,inherited:true,wins:true,restored:true,removed:true});
});

test("adapter buttons keep a capsule by default and explicit glass radii take precedence", async t => {
  const page = await fixture(t);
  await page.addStyleTag({content:".styled { border-radius:8px }"});
  const result = await page.evaluate(async () => {
    const { attachButtonFace, buttonRadius, releaseButtonFallback } = await import("/dist/button-face.js");
    const el = document.createElement("button");
    el.dataset.uiButton = "";
    el.style.cssText = "width:120px;height:52px;border:0;padding:0";
    el.style.borderRadius = buttonRadius();
    document.body.append(el);
    releaseButtonFallback(el);
    const release = attachButtonFace(el);
    const glass = bind(el,{artwork:false});
    await settle();
    const capsule = matches(el,26);
    el.className = "styled";
    await settle();
    const stylesheet = matches(el,8);
    el.className = "";
    el.style.width = "52px";
    await settle();
    const circle = matches(el,26,52,52,"circular");
    el.style.borderRadius = buttonRadius(12);
    await settle();
    const explicitButton = matches(el,12,52,52);
    glass.dispose();
    await settle();
    const restoredFace = getComputedStyle(el).clipPath !== "none";
    const override = bind(el,{radius:7,artwork:false});
    await settle();
    const explicitGlass = matches(el,7,52,52);
    override.dispose();
    await settle();
    const restoredRadius = el.style.borderRadius;
    release();
    return {capsule,stylesheet,circle,explicitButton,restoredFace,explicitGlass,restoredRadius};
  });
  assert.deepEqual(result,{capsule:true,stylesheet:true,circle:true,explicitButton:true,restoredFace:true,explicitGlass:true,restoredRadius:"12px"});
});

test("both clear and regular glass remap the same artwork when only the radius changes", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const {attachGlassBackdrop} = await import("/dist/index.js");
    const pattern = document.createElement("canvas");
    pattern.width = 200;
    pattern.height = 120;
    const ctx = pattern.getContext("2d");
    for (let x = 0; x < pattern.width; x += 5) {
      ctx.fillStyle = x % 10 ? "#ff4016" : "#1478ff";
      ctx.fillRect(x,0,5,120);
    }
    const source = new Image();
    source.src = pattern.toDataURL();
    source.id = "art";
    source.style.cssText = "position:absolute;left:0;top:0";
    await source.decode();
    document.body.append(source);
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;isolation:isolate;left:40px;top:30px;width:120px;height:52px;border-radius:8px";
    document.body.append(el);
    const results = [];
    for (const material of ["clear","regular","direct"]) {
      const glass = material === "direct" ? attachGlassBackdrop(el,{artwork:"#art"}) : bind(el,{material,artwork:"#art"});
      await settle();
      const canvas = el.querySelector("canvas");
      const initial = canvas.toDataURL();
      const clip = canvas.style.clipPath;
      el.style.borderRadius = "18px";
      await settle();
      await settle();
      const changed = !canvas.hidden && canvas === el.querySelector("canvas") && initial !== canvas.toDataURL() &&
        (material !== "direct" || clip !== canvas.style.clipPath);
      el.style.borderRadius = "8px";
      await settle();
      await settle();
      results.push({material,changed,restored:initial === canvas.toDataURL()});
      if (material !== "direct") {
        // Neither update changes the top-left radius. Sample just the
        // affected shoulder, before clipping, to detect a stale lens map.
        el.style.borderRadius = "8px 4px 14px 0";
        await settle();
        const sample = () => canvas.getContext("2d").getImageData(canvas.width-30,0,30,24).data;
        const before = sample();
        el.style.borderTopRightRadius = "24px";
        await settle();
        const remapped = sample().some((value,i) => value !== before[i]);
        el.style.borderRadius = "8px";
        await settle();
        await settle();
        results.push({material:material+" uneven",changed:remapped,restored:initial === canvas.toDataURL()});
      }
      glass.dispose();
    }
    return results;
  });
  assert.deepEqual(result,["clear","clear uneven","regular","regular uneven","direct"].map(material => ({material,changed:true,restored:true})));
});
