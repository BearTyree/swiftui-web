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
after(async () => browser?.close());

async function fixture(t) {
  const page = await browser.newPage({viewport:{width:360,height:180}});
  const errors = [];
  page.on("pageerror",error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors,[]);
  });
  page.setDefaultTimeout(6000);
  await page.route("http://fixture.test/**",route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({contentType:"text/html",body:`<!doctype html><style>
      * { backdrop-filter:none!important; -webkit-backdrop-filter:none!important }
      body { margin:0 }
      #source { position:absolute; inset:0; width:256px; height:120px }
      #host { position:absolute; left:36px; top:36px; width:184px; height:48px }
    </style><div id="host"></div>`});
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({contentType:"text/javascript",path:fileURLToPath(new URL(".." + path,import.meta.url))});
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const {attachGlassSurface} = await import("/dist/index.js");
    const host = document.querySelector("#host");
    const feed = document.createElement("canvas");
    feed.width = 256;
    feed.height = 120;
    let ink = "red";
    window.paint = (color = ink, target = feed) => {
      ink = color;
      const ctx = target.getContext("2d");
      const ramp = ctx.createLinearGradient(0,0,256,0);
      ramp.addColorStop(0,"black");
      ramp.addColorStop(1,color);
      ctx.fillStyle = ramp;
      ctx.fillRect(0,0,256,120);
    };
    paint();
    window.install = (kind,options) => {
      const source = kind === "canvas" ? feed : document.createElement(kind);
      source.id = "source";
      host.before(source);
      if (kind === "video") {
        source.playsInline = source.muted = true;
        source.srcObject = feed.captureStream(24);
        // The capture stream needs a fresh frame after WebKit starts
        // playback. Keep the off-DOM feed running like a real video.
        const send = () => {
          if (!source.isConnected) return;
          paint();
          requestAnimationFrame(send);
        };
        send();
        source.play();
      } else if (kind === "div") source.style.backgroundImage = "linear-gradient(to right,black,red)";
      window.binding = attachGlassSurface(host,options);
      window.lens = host.querySelector('canvas[data-view="ArtworkBackdrop"]');
      window.pixel = (x = lens.width/2, y = lens.height/2) =>
        [...lens.getContext("2d",{willReadFrequently:true}).getImageData(x,y,1,1).data];
      window.source = source;
    };
  });
  return page;
}

for (const kind of ["canvas","video","div"]) {
  const name = kind === "div" ? "CSS gradient" : kind;
  test(`automatic glass refracts both rims over a ${name} and follows changing pixels`, async t => {
    const page = await fixture(t);
    await page.evaluate(kind => install(kind),kind);
    await page.waitForFunction(() => !lens.hidden && pixel()[3] === 255);
    const [left,flat,center,right] = await page.evaluate(() => [1,24,92,182].map(x=>pixel(x)[0]));
    // The unfiltered 256px ramp has R = x. A blur alone preserves it.
    assert.ok(left > 47 && right < 208, "rim source coordinates: " + [left,right]);
    assert.ok(Math.abs(flat-60) <= 3 && Math.abs(center-128) <= 3, "flat source coordinates: " + [flat,center]);
    await page.evaluate(() => {
      if (source.tagName === "DIV") source.style.backgroundImage = "linear-gradient(90deg,black,blue)";
      else paint("blue");
    });
    await page.waitForFunction(() => pixel()[2] > 122 && pixel()[0] < 8);
    await page.evaluate(() => { source.style.translate = "24px"; });
    await page.waitForFunction(() => Math.abs(pixel()[2]-104) < 4);
    await page.evaluate(() => { document.querySelector("#host").style.width = "140px"; });
    await page.waitForFunction(() => lens.width === 140 && Math.abs(pixel()[2]-82) < 4);
    await page.evaluate(() => { source.style.translate = "300px"; });
    await page.waitForFunction(() => lens.hidden && pixel()[3] === 0);
    await page.evaluate(() => {
      binding.dispose();
      source.srcObject?.getTracks().forEach(track => track.stop());
      source.remove();
    });
    assert.equal(await page.locator("canvas, [data-view=GlassSurface]").count(),0);
  });
}

test("clear glass keeps the same refraction and tint as a poster fades to live video", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const ramp = document.createElement("canvas");
    ramp.width = 256;
    ramp.height = 120;
    paint("red",ramp);
    const poster = new Image();
    poster.src = ramp.toDataURL();
    poster.id = "poster";
    poster.style.cssText = "position:absolute; inset:0; pointer-events:none";
    document.querySelector("#host").before(poster);
    await poster.decode();
    paint("blue");
    install("video",{material:"clear", artwork:"#poster, #source", tint:.23});
    source.style.cssText = "opacity:0; pointer-events:none";
  });
  await page.waitForFunction(() => !lens.hidden && pixel()[3] === 255 && source.readyState >= 2);
  const samples = await page.evaluate(async () => {
    const result = [];
    for (const opacity of [0,.04,.5,.96,1,.5,0]) {
      source.style.opacity = opacity;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      result.push({opacity,filter:lens.style.filter,colors:[1,92,182].map(x => pixel(x))});
    }
    binding.dispose();
    source.srcObject.getTracks().forEach(track => track.stop());
    source.remove();
    return result;
  });
  const [first] = samples;
  const references = first.colors.map(([r]) => r);
  assert.ok(references[0] > 47 && references[2] < 208 && Math.abs(references[1]-128) <= 3,JSON.stringify(references));
  for (const {opacity,filter,colors} of samples) {
    assert.equal(filter, first.filter);
    for (const [i,[r,g,b,a]] of colors.entries()) {
      // A red poster and a blue video encode the same x positions.
      const x = references[i];
      assert.ok(Math.abs(r-x*(1-opacity)) < 6 && Math.abs(b-x*opacity) < 6 && g < 6 && a === 255,
        JSON.stringify({opacity,x,r,g,b,a}));
    }
  }
});

test("clear media controls reflect moving colors locally with fixed white ink", async t => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const host = document.querySelector("#host");
    host.style.setProperty("--glass-ink","white");
    install("canvas",{material:"clear"});
    // Two patches under different parts of one rim. Moving the bright
    // patch must leave the dark end and foreground unchanged.
    window.frame = color => {
      const ctx = source.getContext("2d");
      ctx.fillStyle = "black";
      ctx.fillRect(0,0,256,120);
      ctx.fillStyle = color;
      ctx.fillRect(144,0,48,120);
    };
    frame("#259045");
  });
  await page.waitForFunction(() => !lens.hidden && pixel(128,0)[1] > 150);
  const read = () => page.evaluate(() => ({
    rim:pixel(128,0), interior:pixel(128,24), dark:pixel(50,0),
    ink:getComputedStyle(document.querySelector("#host")).color,
  }));
  const green = await read();
  await page.evaluate(() => frame("#c34236"));
  await page.waitForFunction(() => pixel(128,0)[0] > 200 && pixel(128,0)[1] < 150);
  const red = await read();
  assert.equal(green.ink,"rgb(255, 255, 255)");
  assert.equal(red.ink,green.ink);
  assert.ok(green.rim[1] > green.interior[1]+50 && green.rim[1] > green.rim[0]+60);
  assert.ok(red.rim[0] > red.interior[0]+50 && red.rim[0] > red.rim[1]+60);
  assert.deepEqual(red.dark,green.dark);
  await page.evaluate(() => binding.dispose());
});

test("clear and regular glass retain different detail over the same live source", async t => {
  const page = await fixture(t);
  const contrast = {};
  for (const material of ["regular","clear"]) {
    await page.evaluate(material => {
      install("canvas",{material});
      const ctx = source.getContext("2d");
      for (let x=0; x<source.width; x+=4) {
        ctx.fillStyle = x%8 ? "white" : "black";
        ctx.fillRect(x,0,4,source.height);
      }
    },material);
    await page.waitForFunction(() => !lens.hidden && pixel()[3] === 255 && pixel()[0] === pixel()[2]);
    contrast[material] = await page.evaluate(() => {
      const values = Array.from({length:32},(_,i) => pixel(60+i)[0]);
      binding.dispose();
      return Math.max(...values)-Math.min(...values);
    });
  }
  assert.ok(contrast.clear > contrast.regular + 80, JSON.stringify(contrast));
});

test("only standalone clear surfaces shade the inside of their measured rim", async t => {
  const page = await fixture(t);
  const state = await page.evaluate(async () => {
    const host = document.querySelector("#host");
    const edge = () => getComputedStyle(host.querySelector('[data-view="GlassSurface"]'),"::before");
    install("div",{material:"regular"});
    const regular = edge().boxShadow;
    binding.dispose();
    source.remove();
    host.style.borderRadius = "12px 4px 8px 0";
    install("div",{material:"clear"});
    const clear = edge().boxShadow;
    const corners = edge().borderRadius;
    host.setAttribute("data-ui-joined","");
    const joined = edge().boxShadow;
    host.removeAttribute("data-ui-joined");
    window.edge = edge;
    return {regular,clear,corners,joined};
  });
  assert.equal(state.regular,"none");
  assert.match(state.clear,/inset/);
  assert.equal(state.corners,"12px 4px 8px 0px");
  assert.equal(state.joined,"none");
  await page.emulateMedia({contrast:"more"});
  await page.waitForFunction(() => edge().display === "none");
  await page.evaluate(() => binding.dispose());
});

test("a tainted canvas cannot leak old pixels or poison a later readable frame", async t => {
  const page = await fixture(t);
  await page.route("http://other.test/image.svg",route => route.fulfill({contentType:"image/svg+xml",body:
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="120"><rect width="256" height="120" fill="white"/></svg>'}));
  await page.evaluate(() => install("canvas",{material:"clear"}));
  await page.waitForFunction(() => !lens.hidden && pixel()[0] > 120);
  const tainted = await page.evaluate(async () => {
    const image = new Image();
    image.src = "http://other.test/image.svg";
    await image.decode();
    const ctx = source.getContext("2d");
    ctx.drawImage(image,0,0);
    try { ctx.getImageData(0,0,1,1); } catch (error) { return error.name; }
  });
  assert.equal(tainted,"SecurityError");
  await page.waitForFunction(() => lens.hidden && pixel()[3] === 0);
  await page.evaluate(() => {
    source.width = 256;
    // Some engines retain the source's taint across a bitmap reset. In
    // that case feed the same lens a fresh, origin-clean canvas instead.
    try { source.getContext("2d").getImageData(0,0,1,1); }
    catch (error) {
      if (error.name !== "SecurityError") throw error;
      const clean = source.cloneNode(false);
      source.replaceWith(clean);
      window.source = clean;
    }
    paint("blue",source);
    if (source.getContext("2d").getImageData(128,60,1,1).data[2] < 120) throw Error("Missing clean source");
  });
  await page.waitForFunction(() => !lens.hidden && pixel()[2] > 120);
  await page.emulateMedia({contrast:"more"});
  await page.waitForFunction(() => lens.hidden && pixel()[3] === 0);
  await page.evaluate(() => paint("red",source));
  await page.emulateMedia({contrast:"no-preference"});
  await page.waitForFunction(() => !lens.hidden && pixel()[0] > 120);
  await page.evaluate(() => binding.dispose());
});

test("automatic glass draws repeated stripes and multiple gradient layers in paint order", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    await install("div");
    source.style.backgroundImage = "radial-gradient(circle at center, lime 0px, lime 16px, transparent 16px), " +
      "repeating-linear-gradient(to right, red 0px, red 32px, blue 32px, blue 64px)";
  });
  await page.waitForFunction(() => !lens.hidden && pixel()[1] > 240);
  // x=44 and x=140 project to 80 and 176 in the stripes.
  assert.deepEqual(await page.evaluate(() => [pixel(44),pixel(140)]),[[255,0,0,255],[0,0,255,255]]);
  await page.evaluate(() => {
    source.style.backgroundImage = "conic-gradient(at center, lime 0deg, lime 180deg, blue 180deg, blue 360deg)";
  });
  await page.waitForFunction(() => pixel(44)[2] > 245 && pixel(140)[1] > 245);
  await page.evaluate(() => { source.style.backgroundSize = "16px 32px"; });
  await page.waitForFunction(() => lens.hidden && pixel()[3] === 0);
  await page.evaluate(() => binding.dispose());
});

test("scoped glass respects object-fit and a selector, and stops polling outside the content", async t => {
  const page = await fixture(t);
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    window.reads = 0;
    CanvasRenderingContext2D.prototype.drawImage = function (image,...args) {
      if (image === window.source) reads++;
      return draw.call(this,image,...args);
    };
    const scope = document.createElement("main");
    scope.style.background = "linear-gradient(black,white)";
    scope.style.height = "120px";
    document.body.prepend(scope);
    install("canvas",{content:scope,artwork:"canvas"});
    scope.append(source);
    source.style.cssText = "width:200px;object-fit:cover;object-position:100% 0%";
  });
  // Width crops 56px from the left. The center samples x = 36 + 92 + 56.
  await page.waitForFunction(() => !lens.hidden && Math.abs(pixel()[0]-184) < 3);
  await page.evaluate(() => { document.querySelector("#host").style.translate = "230px"; });
  await page.waitForFunction(() => lens.hidden && pixel()[3] === 0);
  const counts = await page.evaluate(async () => {
    const before = reads;
    for (let i=0; i<5; i++) await new Promise(requestAnimationFrame);
    return [before,reads];
  });
  assert.ok(counts[0] > 0);
  assert.equal(counts[0],counts[1]);
  await page.evaluate(() => { document.querySelector("#host").style.translate = "-20px"; });
  await page.waitForFunction(() => !lens.hidden && Math.abs(pixel()[0]-164) < 3);
  await page.evaluate(() => binding.dispose());
});
