import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright";
import { startMusic } from "../tools/music.mjs";

const isWebKit = process.env.BROWSER === "webkit";
const isFirefox = process.env.BROWSER === "firefox";
let server, browser;
before(async () => {
  server = await startMusic(0);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = isFirefox ? await firefox.launch() : isWebKit ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => {
  server?.close();
  await browser?.close();
});

// Check actual painted glyphs, including any scrim, filter and artwork beneath
// them. Ignore isolated extreme pixels at the ends of the luminance range.
async function checkControls(page, selectors) {
  const png = (await page.screenshot({ scale: "css" })).toString("base64");
  const ratios = await page.evaluate(async ({ png, selectors }) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const surface = document.createElement("canvas");
    surface.width = image.width;
    surface.height = image.height;
    const ctx = surface.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const linear = v => v <= 10 ? v / 3294.6 : ((v / 255 + .055) / 1.055) ** 2.4;
    return selectors.map(selector => {
      const glyph = document.querySelector(selector);
      const button = glyph.closest("button");
      const { x, y, width, height } = glyph.getBoundingClientRect();
      if (!button.contains(document.elementFromPoint(x + width / 2, y + height / 2)) || button.disabled)
        throw Error(selector + " is unreachable");
      const pixels = ctx.getImageData(Math.round(x), Math.round(y), width, height).data;
      const luma = [];
      for (let i = 0; i < pixels.length; i += 4) {
        luma.push(.2126 * linear(pixels[i]) + .7152 * linear(pixels[i+1]) + .0722 * linear(pixels[i+2]));
      }
      luma.sort((a, b) => a - b);
      const trim = Math.floor(luma.length * .03);
      return (luma.at(-1 - trim) + .05) / (luma[trim] + .05);
    });
  }, { selectors, png });
  selectors.forEach((key, i) => assert.ok(ratios[i] >= (key.endsWith("svg") ? 3 : 4.5),
    key + " has low rendered contrast (" + ratios[i].toFixed(2) + ")"));
}

for (const phone of [false, true]) {
  test("Coda glass and accessible alternatives on " + (phone ? "phone" : "desktop"), async t => {
    // A short phone viewport places the floating dock over the release artwork.
    const viewport = phone ? { width: 390, height: 490 } : { width: 1280, height: 800 };
    const page = await browser.newPage({
      viewport, isMobile: phone && !isFirefox, hasTouch: phone, reducedMotion: "reduce", colorScheme: "dark",
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    page.setDefaultTimeout(6000);
    await page.goto("http://127.0.0.1:" + server.address().port);
    const controls = ["#featuredPlay span", "#heroHeart svg", "#miniOpen strong", "#mini-play svg"];
    if (phone) controls.push("#mobileNav [data-nav=library] svg");
    const surfaces = phone ? ["#dock", "#mobileNav"] : ["#dock"];

    for (const reduced of [false, true]) {
      if (reduced && phone && !isWebKit && !isFirefox) {
        // Playwright exposes contrast directly, but transparency only via CDP.
        const session = await page.context().newCDPSession(page);
        await session.send("Emulation.setEmulatedMedia", { features: [
          { name: "prefers-reduced-motion", value: "reduce" },
          { name: "prefers-reduced-transparency", value: "reduce" },
        ] });
      } else if (reduced) await page.emulateMedia({ contrast: "more" });

      await page.waitForFunction(reduced => ["#featuredPlay", "#heroHeart"].every(key => {
        const lens = document.querySelector(key + " canvas");
        if (!lens) return false;
        const { width, height } = lens;
        const strip = lens.getContext("2d").getImageData(width >> 1, 0, 1, height).data;
        if (reduced) return !strip.some(value => value);
        const center = (height >> 1) * 4;
        // A specular edge and painted center rule out blank or flat canvases.
        return lens.offsetWidth > 0 && strip[center+3] > 0 &&
          strip.some((v, i) => i % 4 !== 3 && Math.abs(v - strip[center + i % 4]) > 12);
      }), reduced);
      // Chromium loads the displacement texture asynchronously. WebKit uses blur.
      await page.waitForFunction(({ surfaces, reduced, isWebKit }) => surfaces.every(key => {
        const style = getComputedStyle(document.querySelector(key + " > [data-view=GlassSurface]"));
        const filter = style.backdropFilter || style.webkitBackdropFilter;
        if (reduced) return filter === "none";
        return filter.includes("blur(") && (isWebKit || filter.includes("url("));
      }), { surfaces, reduced, isWebKit:isWebKit || isFirefox });
      await checkControls(page, controls);
      await page.click("#miniOpen");
      await page.locator("#full-play").waitFor();
      await checkControls(page, ["#full-play svg"]);
      await page.click("#collapse");
      await page.locator("#player").waitFor({ state: "hidden" });
    }
  });
}

async function checkCorners(page, selector, circle = false) {
  await page.locator(selector).first().waitFor();
  // Check the painted layer after layout. A CSS round rect or ellipse can
  // have the right radius yet still miss the continuous curve's shoulders.
  const outlines = await page.locator(selector).evaluateAll(async nodes => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return nodes.map(node => {
      const { clipPath } = getComputedStyle(node);
      return { cubics:(clipPath.match(/C/gi) || []).length,
        width:node.offsetWidth, height:node.offsetHeight };
    });
  });
  assert.ok(outlines.length, selector);
  for (const {cubics,width,height} of outlines) {
    if (circle) assert.equal(width, height, selector);
    assert.ok(circle ? cubics === 4 : cubics >= 12,
      `${selector} (${width}×${height}) has ${cubics} cubic segments`);
  }
}

test("Coda uses SwiftUI Web views and continuous shapes through queue edits", async t => {
  const page = await browser.newPage({ viewport:{ width:1280, height:800 }, reducedMotion:"reduce" });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:" + server.address().port);
  async function views() {
    // Ignore SVG primitives and the library's decorative mask and mirrored pixels.
    const missing = await page.locator("body *:not([data-view])").evaluateAll(nodes => nodes
      .filter(node => node.getBoundingClientRect().width > 0 &&
        !node.matches("svg *, [data-view=BackgroundExtension] *"))
      .map(node => node.outerHTML.slice(0,100)));
    assert.deepEqual(missing, []);
    assert.equal(await page.locator(`button:not([data-view=Button]), input[type=range]:not([data-view=Slider]),
      input[type=search]:not([data-view=TextField])`).count(), 0);
  }
  await page.locator("#rail button").first().waitFor();
  await views();
  for (const selector of ["#feature", "#rail .art", "#thumb", "#picks .song .art"]) {
    await checkCorners(page, selector + ' > [data-view="ArtworkEdge"]');
  }
  for (const selector of ["#feature", "#rail .art", "#thumb", "#picks .song .art",
    "#sidebar [aria-current]", "#dock > [data-view=GlassSurface]", "#featuredPlay > [data-view=GlassSurface]"]) {
    await checkCorners(page,selector);
  }
  await checkCorners(page,"#heroHeart > [data-view=GlassSurface]",true);
  await page.click("#miniOpen");
  await page.locator("#player[data-view=FullScreenCover]").waitFor();
  await page.click("#showQueue");
  await page.locator("#queue[data-view=Inspector]").waitFor();
  const rows = page.locator("#upcoming .song");
  const first = await rows.first().getAttribute("data-track");
  await rows.first().locator('[data-move="1"]').click();
  assert.equal(await rows.nth(1).getAttribute("data-track"), first);
  await views();
  await checkCorners(page,"#cover");
  await checkCorners(page,"#player .mode > [data-view=GlassSurface]");
  await checkCorners(page,"#upcoming .song .art");
});

test("Coda keeps continuous corners as controls change state and Search moves between layouts", async t => {
  const page = await browser.newPage({ viewport:{width:1440,height:900}, reducedMotion:"reduce", colorScheme:"light" });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.click("#mini-shuffle");
  await page.mouse.move(0,0);
  await checkCorners(page,'#mini-shuffle[aria-pressed="true"]');
  await page.click("#miniOpen");
  await checkCorners(page,'#full-shuffle[aria-pressed="true"]');
  await page.click("#showLyrics");
  await checkCorners(page,'#showLyrics[aria-pressed="true"]');
  await page.click("#showQueue");
  await checkCorners(page,'#showQueue[aria-expanded="true"]');
  await page.click("#closeQueue");
  await page.click("#collapse");
  await page.locator("#player").waitFor({state:"hidden"});
  await page.focus("#search");
  await checkCorners(page,"#sidebar .search:focus-within");
  await page.setViewportSize({ width:390, height:844 });
  await page.click("footer [data-nav=search]");
  await checkCorners(page,"#scroller .search:focus-within");
  // The red focus indicator lives outside the new clip. Sample just above
  // the field, where an overly aggressive clip leaves only a white header.
  const box = await page.locator("#scroller .search").boundingBox();
  const strip = await page.screenshot({clip:{
    x:Math.round(box.x + box.width/2), y:Math.round(box.y)-3, width:1, height:3,
  }});
  const ring = await page.evaluate(async png => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(image,0,0);
    const pixels = ctx.getImageData(0,0,1,3).data;
    return [0,4,8].some(i => pixels[i]-pixels[i+1] > 80);
  }, strip.toString("base64"));
  assert.ok(ring,"Search focus ring is clipped");
  // Each edit replaces all results, well after the first mount.
  for (const title of ["Velvet Hour","Third Rail"]) {
    await page.fill("#search",title);
    await page.locator("#results").getByText(title,{ exact:true }).waitFor();
    await checkCorners(page,"#results .song .art");
  }
  await page.locator("#search").blur();
  await checkCorners(page,"#scroller .search:not(:focus-within)");
});

test("sidebar artwork follows vertical scrolling and mirrors horizontal scrolling", async t => {
  const page = await browser.newPage({ viewport:{ width:1280, height:800 }, reducedMotion:"reduce" });
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto("http://127.0.0.1:" + server.address().port);
  const strips = "#sidebar [data-view=BackgroundExtension] > *";
  await page.waitForFunction(s => {
    const layers = [...document.querySelectorAll(s)];
    return layers.some(n => n.childElementCount === 1) && layers.some(n => n.childElementCount > 1);
  }, strips);
  const start = await page.locator(strips).evaluateAll(nodes => {
    const hero = nodes.find(n => n.childElementCount === 1);
    const rail = nodes.find(n => n.childElementCount > 1);
    return { x:rail.getBoundingClientRect().x, y:hero.getBoundingClientRect().y };
  });
  await page.evaluate(() => {
    document.querySelector("#scroller").scrollTop = 100;
    document.querySelector("#rail").scrollLeft = document.querySelector("#rail").scrollWidth;
  });
  await page.waitForFunction(({ strips, start }) => {
    const nodes = [...document.querySelectorAll(strips)];
    const {x} = nodes.find(n => n.childElementCount > 1).getBoundingClientRect();
    const {y} = nodes.find(n => n.childElementCount === 1).getBoundingClientRect();
    const dx = document.querySelector("#rail").scrollLeft, dy = document.querySelector("#scroller").scrollTop;
    return dx > 0 && dy > 0 && Math.abs(x - start.x - dx) < 1 && Math.abs(y - start.y + dy) < 1;
  }, { strips, start });
});

test("a default glass view bends the painted diagonal with browser backdrop filters disabled", async t => {
  const page = await browser.newPage({viewport:{width:460,height:200},deviceScaleFactor:2});
  t.after(() => page.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  await page.route("**/fixture.html", route => route.fulfill({
    contentType:"text/html", body:'<!doctype html><style>body{margin:0} *{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}</style><body></body>'
  }));
  await page.route("**/diagonal.svg", route => route.fulfill({contentType:"image/svg+xml", body:
    '<svg xmlns="http://www.w3.org/2000/svg" width="460" height="200"><rect width="460" height="200" fill="black"/><path d="M30 0H460V200H430Z" fill="white"/></svg>'}));
  await page.goto(origin+"/fixture.html");
  await page.evaluate(async () => {
    const {Button, Image, glassEffect, mountView} = await import("./dist/index.js");
    const background = Image({src:"./diagonal.svg",alt:""});
    const control = glassEffect(Button({"aria-label":"Test",style:"position:absolute;left:30px;top:72px;width:400px;height:56px"}));
    window.binding = mountView(document.body,background,control);
    await background.decode();
  });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("button canvas:not([hidden])");
    return canvas && canvas.width === 400 && canvas.getContext("2d").getImageData(280,28,1,1).data[3] > 200;
  },null,{timeout:5000});
  const png = (await page.screenshot({scale:"css"})).toString("base64");
  const samples = await page.evaluate(async png => {
    const image = new Image();
    image.src="data:image/png;base64," + png;
    await image.decode();
    const canvas=document.createElement("canvas");
    canvas.width=460;canvas.height=200;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    // The unfiltered edge follows x = 30 + 2y. Pure blur preserves this crossing.
    return [75,100,124].map(y => {
      const data=ctx.getImageData(0,y,460,1).data;
      const midpoint=(data[100*4]+data[340*4])/2;
      let x=100;
      while(x<340 && data[x*4]<midpoint) x++;
      return x-(30+2*y);
    });
  },png);
  assert.ok(samples[0]>17 && Math.abs(samples[1])<5 && samples[2]<-17, "edge displacement in px: "+samples);
  await page.evaluate(()=>window.binding.dispose());
  assert.equal(await page.locator("button, canvas, filter").count(),0);
});

test("glassEffect finds artwork and releases its layers inside a shadow root", async t => {
  const page = await browser.newPage({ viewport:{width:360,height:180} });
  t.after(() => page.close());
  await page.route("**/shadow.html", route => route.fulfill({
    contentType:"text/html", body:'<!doctype html><div id="host" style="position:relative"></div>'
  }));
  await page.goto("http://127.0.0.1:" + server.address().port + "/shadow.html");
  await page.evaluate(async () => {
    const {Button, Image, glassEffect, mountView} = await import("./dist/index.js");
    const root = document.querySelector("#host").attachShadow({mode:"open"});
    const source = document.createElement("canvas");
    source.width = 320;
    source.height = 140;
    const ctx = source.getContext("2d");
    ctx.fillStyle = "red";
    ctx.fillRect(0,0,160,140);
    ctx.fillStyle = "blue";
    ctx.fillRect(160,0,160,140);
    const artwork = Image({src:source.toDataURL(),alt:""});
    const control = glassEffect(Button({"aria-label":"Test",style:"position:absolute;left:20px;top:42px;width:280px;height:56px"}));
    window.binding = mountView(root,artwork,control);
    await artwork.decode();
  });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("#host").shadowRoot.querySelector("button canvas:not([hidden])");
    if (!canvas) return false;
    const ctx = canvas.getContext("2d");
    const pixel = x => ctx.getImageData(canvas.width*x,canvas.height/2,1,1).data;
    const left = pixel(.25), right = pixel(.75);
    return left[0] > left[2]+100 && right[2] > right[0]+100 && Math.min(left[3],right[3]) > 200;
  },null,{timeout:5000});
  assert.deepEqual(await page.evaluate(() => {
    const root = document.querySelector("#host").shadowRoot;
    const control = root.querySelector("button");
    window.binding.dispose();
    return [root.childElementCount,control.querySelectorAll("canvas").length,document.querySelectorAll("filter").length];
  }),[0,0,0]);
});

test("glassEffect samples moving artwork throughout a SwiftUI Web spring", async t => {
  const page = await browser.newPage({ viewport:{width:480,height:192}, reducedMotion:"no-preference" });
  t.after(() => page.close());
  await page.route("**/motion.html", route => route.fulfill({
    contentType:"text/html",body:'<!doctype html><style>body{margin:0}</style><body></body>'
  }));
  await page.goto("http://127.0.0.1:" + server.address().port + "/motion.html");
  const result = await page.evaluate(async () => {
    const {Button, Image, glassEffect, mountView, attachMotion, Spring} = await import("./dist/index.js");
    const source = document.createElement("canvas");
    source.width = 480;
    source.height = 192;
    const ctx = source.getContext("2d");
    const ramp = ctx.createLinearGradient(0,0,480,0);
    ramp.addColorStop(0,"black");
    ramp.addColorStop(1,"white");
    ctx.fillStyle = ramp;
    ctx.fillRect(0,0,480,192);
    const photo = Image({src:source.toDataURL(),alt:""});
    const lens = glassEffect(Button({"aria-label":"Move",style:"position:absolute;left:20px;top:64px;width:80px;height:56px"}));
    const app = mountView(document.body,photo,lens);
    const motion = attachMotion(lens,{property:"translateX",initialValue:0,spring:Spring.smooth({duration:1})});
    await photo.decode();
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const canvas = lens.querySelector("canvas");
    for (let i=0;i<60 && canvas.hidden;i++) await frame();
    const sample = () => canvas.getContext("2d",{willReadFrequently:true}).getImageData(40,28,1,1).data[0];
    const initial = sample();
    const finished = motion.animate(360);
    const samples = [];
    while (lens.getAnimations().length && samples.length < 140) {
      await frame();
      samples.push({x:lens.getBoundingClientRect().x,value:sample()});
    }
    await finished;
    await frame();
    const final = sample();
    motion.dispose();
    app.dispose();
    return { initial, final, middle:samples.filter(s=>s.x > 90 && s.x < 315) };
  });
  assert.ok(result.initial < 40 && result.final > 210, JSON.stringify(result));
  assert.ok(result.middle.length >= 2 && result.middle.some(({value})=>value>68 && value<190),
    "The lens should sample intermediate positions. " + JSON.stringify(result));
});
