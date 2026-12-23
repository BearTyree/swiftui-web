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

test("bars inherit glass exactly once, and an edge follows its scroller", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const { Toolbar, TabBar, Button, ScrollView, Text, Group, glassEffect, mountView, scrollEdgeEffect } =
      await import("/dist/index.js");
    const bar = Toolbar({}, Button("Play",()=>{}));
    const tabs = TabBar({},Button("Home",()=>{}));
    const plain = Toolbar({glass:false},"Plain");
    const single = glassEffect(glassEffect(Toolbar({cornerRadius:8},"Explicit")),"clear");
    const top = scrollEdgeEffect(Toolbar({glass:false},Text("Music")),{end:100});
    const page = ScrollView({style:"height:160px"},top,Group({style:"height:420px"}));
    const mount = mountView(document.body,bar,tabs,plain,single,page);
    const counts = () => [bar,tabs,plain,single,top].map(el=>el.querySelectorAll(':scope > [data-view="GlassSurface"]').length);
    await settle();
    const initial = counts();
    const before = getComputedStyle(top,"::before").opacity;
    page.scrollTop = 50;
    await settle();
    const after = getComputedStyle(top,"::before").opacity;
    const explicit = single.dataset.glass;
    mount.dispose();
    return {initial,explicit,before,after,end:counts(),clean:!top.hasAttribute("data-ui-scroll-edge")};
  });
  assert.deepEqual(result,{initial:[1,1,0,1,0],explicit:"clear",before:"0",after:"0.5",end:[0,0,0,0,0],clean:true});
});

test("a moving glass pair shares one refracting surface, separates, and restores individual controls", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const { Group, Button, GlassEffectContainer, glassEffect, mountView, attachMotion, Spring } = await import("/dist/index.js");
    window.taps = 0;
    const button = (id,title) => glassEffect(Button({id,style:"width:56px;height:56px;border-radius:50%",action:()=>taps++},title));
    const a = button("first","A"), b = button("second","B");
    const group = GlassEffectContainer({id:"group",spacing:20,style:"gap:8px"},a,b);
    const bg = Group({ style:"padding:70px;background:linear-gradient(90deg,red 0%,blue 32%,green 70%)" },group);
    window.mount = mountView(document.body,bg);
    window.move = attachMotion(b,{property:"translateX",initialValue:0,spring:Spring.smooth({duration:.25})});
    a.focus();
  });
  const joined = '#group[data-ui-merged] > [data-ui-glass-group]';
  await page.locator(joined).waitFor({timeout:4000});
  await page.waitForFunction(()=> {
    const canvas = document.querySelector("[data-ui-glass-group] canvas");
    return canvas?.width === 120 && !canvas.hidden;
  },null,{timeout:4000});
  const inspect = () => page.evaluate(() => {
    const layer = document.querySelector("[data-ui-glass-group]");
    const canvas = layer.querySelector("canvas");
    const line = canvas.getContext("2d").getImageData(60,28,1,1).data;
    return [document.querySelectorAll("[data-ui-joined]").length, document.activeElement.id,
      getComputedStyle(layer).clipPath.startsWith("path("),line[3]>200];
  });
  assert.deepEqual(await inspect(),[2,"first",true,true]);
  await page.evaluate(()=>move.animate(72));
  await page.locator(joined).waitFor({state:"detached",timeout:3000});
  assert.equal(await page.locator("[data-ui-joined]").count(),0);
  await page.evaluate(()=>move.animate(0));
  await page.locator(joined).waitFor({timeout:3000});
  assert.equal(await page.evaluate(()=>document.activeElement.id),"first");
  await page.click("#second");
  assert.equal(await page.evaluate(()=>taps),1);
  await page.evaluate(()=>{ move.dispose(); mount.dispose(); });
  assert.equal(await page.locator("[data-ui-glass-group], [data-ui-joined], svg filter").count(),0);
});

test("direct bindings respect each source boundary and preserve one plate through interruption", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const {attachGlassEffectContainer, attachGlassSurface} = await import("/dist/index.js");
    const host = document.createElement("div");
    host.style.gap = "4px";
    const nodes = Array.from({length:3}, () => {
      const node = document.createElement("button");
      node.style.cssText = "width:54px;height:54px;border-radius:50%";
      host.append(node);
      return node;
    });
    document.body.append(host);
    const group = attachGlassEffectContainer(host);
    const controls = nodes.map((el,i)=>attachGlassSurface(el,{artwork:i===2 ? "img" : false}));
    group.refresh();
    const plate = host.querySelector("[data-ui-glass-group]");
    const joined = () => nodes.map(el=>el.hasAttribute("data-ui-joined"));
    const answer = {joined:joined(), position:getComputedStyle(plate).position,
      opticalSourceDisabled:!plate.querySelector("canvas")};
    nodes[0].style.translate = "-4px";
    group.refresh();
    answer.same = plate === host.querySelector("[data-ui-glass-group]");
    nodes[0].style.translate = "-48px";
    await settle();
    answer.split = joined();
    for (const binding of controls) binding.dispose();
    group.dispose();
    answer.left = host.querySelectorAll("[data-ui-glass-group],[data-view=GlassSurface],[data-ui-joined]").length;
    return answer;
  });
  assert.deepEqual(result,{joined:[true,true,false],position:"absolute",opticalSourceDisabled:true,
    same:true,split:[false,false,false],left:0});
});
