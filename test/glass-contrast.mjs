import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : process.env.BROWSER === "firefox" ? await firefox.launch()
    : await chromium.launch(existsSync(chrome) ? {channel:"chrome"} : {});
});
after(() => browser?.close());

const black = "rgb(0, 0, 0)", white = "rgb(255, 255, 255)";
async function fixture(t) {
  const page = await browser.newPage({ viewport:{width:360,height:240}, reducedMotion:"reduce" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors,[]); });
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({
      contentType:"text/html", body:'<!doctype html><style>body{margin:0;background:white}button{position:absolute;left:28px;width:120px;height:44px}.fixed{color:white}</style><body></body>',
    });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({contentType:"text/javascript",path:fileURLToPath(new URL(".." + path,import.meta.url))});
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    window.ui = await import("/dist/index.js");
    window.photo = async () => {
      const img = new Image();
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect width="180" height="240" fill="#080808"/><rect x="180" width="180" height="240" fill="white"/></svg>';
      img.src = "data:image/svg+xml," + encodeURIComponent(svg);
      document.body.prepend(img);
      await img.decode();
      return img;
    };
  });
  return page;
}

test("regular and clear glass follow moving artwork and reuse the renderer's pixels", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const {Button,Text,glassEffect,mountView} = ui;
    const photo = await window.photo();
    window.readbacks = 0;
    const read = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function(...args) {
      if (this.canvas.dataset.view === "ArtworkBackdrop") window.readbacks++;
      return read.apply(this,args);
    };
    const controls = ["regular","clear"].map((material,i) =>
      glassEffect(Button({style:"top:"+(30+90*i)+"px"},Text(material)),material));
    window.binding = mountView(document.body,photo,...controls);
  });
  for (const [offset,ink] of [[0,white],[180,black],[0,white]]) {
    await page.locator("button").evaluateAll((buttons,x) => {
      for (const b of buttons) b.style.translate = x+"px";
    },offset);
    await page.waitForFunction(color => [...document.querySelectorAll("button")].every(el =>
      el.querySelector("canvas:not([hidden])") && getComputedStyle(el.querySelector("span")).color === color),ink);
  }
  assert.equal(await page.evaluate(() => { window.binding.dispose(); return window.readbacks; }),0);
});

test("shared bars sample each label on a split scene and keep selected colors", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const {TabBar,Toolbar,Button,mountView} = ui;
    const photo = await window.photo();
    const video = document.createElement("video");
    video.style.display = "none";
    const css = document.createElement("style");
    css.textContent = 'button[aria-pressed=true]{color:rgb(25,32,40);background:white}';
    document.head.append(css);
    const bars = [TabBar,Toolbar].map((bar,i) => bar({
      glass:{material:"clear",artwork:"img,video"},
      style:"position:absolute;left:20px;top:"+(40+100*i)+"px;width:320px;height:52px"
    },...["Left","Middle","Right"].map((title,index) =>
      Button({style:"position:static;flex:1;width:auto","aria-pressed":index===1?"true":"false"},title))));
    window.binding = mountView(document.body,photo,video,...bars);
    window.buttons = [...document.querySelectorAll("button")];
  });
  const check = colors => page.waitForFunction(colors => window.buttons.every((button,i) =>
    getComputedStyle(button).color === colors[i%3]),colors);
  const selected = "rgb(25, 32, 40)";
  await check([white,selected,black]);
  await page.emulateMedia({contrast:"more"});
  await check([white,selected,white]);
  await page.emulateMedia({contrast:"no-preference"});
  await check([white,selected,black]);
  await page.evaluate(() => document.body.style.setProperty("--glass-ink","#111111"));
  await check(["rgb(17, 17, 17)",selected,"rgb(17, 17, 17)"]);
  assert.equal(await page.evaluate(() => {
    window.binding.dispose();
    return window.buttons.some(b => b.hasAttribute("data-ui-bar-ink"));
  }),false);
});

test("CSS foreground, inherited --glass-ink, and inline colors retain precedence", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    await window.photo();
    const {Button,Group,attachGlassSurface} = ui;
    const fixed = Button({class:"fixed",style:"top:20px;left:200px"},"Play");
    const inherited = Button({style:"top:90px"},"Play");
    const inline = Button({style:"top:160px;color:#763890!important"},"Play");
    document.body.append(fixed,Group({style:"--glass-ink:#201020"},inherited),inline);
    window.controls = [fixed,inherited,inline].map(b => attachGlassSurface(b,{material:"clear"}));
  });
  await page.waitForFunction(() => document.querySelectorAll("button canvas:not([hidden])").length === 3);
  const result = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")];
    const colors = buttons.map(b => getComputedStyle(b).color);
    // On a white photo, explicitly white ink still needs the dark finish.
    const levels = buttons.map(b => {
      const c = b.querySelector("canvas");
      return c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data[0];
    });
    return {colors,levels};
  });
  assert.deepEqual(result.colors,[white,"rgb(32, 16, 32)","rgb(118, 56, 144)"]);
  assert.ok(result.levels[0] < 120 && result.levels[1] > 120, JSON.stringify(result));
  await page.locator("button").first().evaluate(b => b.classList.remove("fixed"));
  await page.locator("button").nth(1).evaluate(b => b.parentElement.style.removeProperty("--glass-ink"));
  await page.waitForFunction(([black,white]) => {
    const [first,second] = document.querySelectorAll("button");
    return getComputedStyle(first).color === black && getComputedStyle(second).color === white;
  },[black,white]);
  const restored = await page.evaluate(() => {
    window.controls.forEach(binding => binding.dispose());
    const buttons = [...document.querySelectorAll("button")];
    return {styles:buttons.map(b => b.style.getPropertyValue("--ui-glass-ink")),
      priority:buttons[2].style.getPropertyPriority("color")};
  });
  assert.deepEqual(restored,{styles:["","",""],priority:"important"});
});

test("solid glass and accessibility changes replace stale artwork ink", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const {Button,glassEffect,mountView} = ui;
    const layer = document.createElement("div");
    layer.style.cssText = "width:360px;height:100px;background:linear-gradient(white,white)";
    const active = glassEffect(Button({style:"top:20px"},"Playlist"));
    const solid = glassEffect(Button({style:"top:140px;--glass-solid:white"},"Library"),{artwork:false});
    mountView(document.body,layer,active,solid);
  });
  const colors = ([a,b],hidden) => page.waitForFunction(({a,b,hidden}) => {
    const [one,two] = document.querySelectorAll("button");
    return one.querySelector("canvas").hidden === hidden &&
      getComputedStyle(one).color === a && getComputedStyle(two).color === b;
  },{a,b,hidden});
  await colors([black,black],false);
  await page.locator("button").first().evaluate(el => el.style.setProperty("--glass-brightness","20%"));
  await colors([white,black],false);
  await page.locator("button").first().evaluate(el => el.style.removeProperty("--glass-brightness"));
  await colors([black,black],false);
  await page.emulateMedia({contrast:"more"});
  await colors([white,black],true);
  await page.emulateMedia({contrast:"no-preference"});
  await colors([black,black],false);
  if (browser.browserType() === "chromium") {
    await page.emulateMedia({forcedColors:"active"});
    await page.waitForFunction(() => document.querySelector("canvas").hidden &&
      [...document.querySelectorAll("button")].every(b => !b.style.getPropertyValue("--ui-glass-ink")));
  }
});

test("glass follows the page color even when the body has no in-flow children", async t => {
  const page = await fixture(t);
  const colors = await page.evaluate(() => {
    const button = ui.Button({style:"top:120px"},"Reader");
    document.body.append(button);
    const binding = ui.attachGlassSurface(button);
    const read = () => getComputedStyle(button).color;
    const colors = [read()];
    document.body.style.background = "black";
    binding.refresh();
    colors.push(read());
    binding.dispose();
    return colors;
  });
  assert.deepEqual(colors,[black,white]);
});

test("glass in a full-screen presentation follows the noninteractive backdrop above the page", async t => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const { FullScreenCover, Group, Button, glassEffect, mountView } = ui;
    const fill = "position:absolute;inset:0;pointer-events:none";
    const back = Group({style:fill+";z-index:-2;background:white"});
    const front = Group({id:"front",style:fill+";z-index:-1;background:#202025"});
    const player = FullScreenCover({style:"isolation:isolate;background:transparent"}, back, front,
      glassEffect(Button({id:"collapse",style:"top:20px;background:#ffffff18"},"Down"),"clear"));
    window.screenBinding = mountView(document.body,player);
    player.showModal();
  });
  const check = color => page.waitForFunction(color=>getComputedStyle(document.querySelector("#collapse")).color===color,color);
  await check(white);
  await page.locator("#front").evaluate(el=>el.style.backgroundColor="white");
  await check(black);
  await page.locator("#front").evaluate(el=>el.style.backgroundColor="#202025");
  await check(white);
  await page.evaluate(()=>screenBinding.dispose());
});
