import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { roundedRectangle, unevenRoundedRectangle } from "../dist/geometry.js";

const fixture = `<!doctype html>
<meta charset="utf-8">
<style>
  body { margin: 0 }
  #surface { width: 120px; height: 64px; box-sizing: border-box }
</style>
<div id="surface"><div id="child"></div></div>`;

// Build an exact allowlist once. Never resolve request paths against the filesystem.
const routes = new Map([["/", ["text/html", fixture]]]);
const dist = new URL("../dist/", import.meta.url);
for (const file of readdirSync(dist, { withFileTypes: true })) {
  if (file.isFile() && /^[\w-]+\.js$/.test(file.name)) {
    routes.set(`/dist/${file.name}`, ["text/javascript", readFileSync(new URL(file.name, dist))]);
  }
}
const server = createServer((request, response) => {
  const route = request.method === "GET" && routes.get(request.url);
  if (!route) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": route[0] }).end(route[1]);
});

let browser;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server.close();
  await browser?.close();
});

function browserTest(name, run) {
  test(name, async t => {
    const page = await browser.newPage({ colorScheme: "light", reducedMotion: "no-preference", hasTouch: true });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await run(page);
    assert.deepEqual(errors, []);
  });
}

browserTest("rounded clip follows fractional border boxes, updates hit testing and cleans up", async page => {
  const surface = page.locator("#surface");
  await surface.evaluate(async element => {
    const { attachRoundedClip } = await import("/dist/clip.js");
    element.style.cssText = "padding:4px; border:2px solid; transform:scale(1.5); transform-origin:0 0";
    window.clip = attachRoundedClip(element, { cornerRadius: 20 });
    element.style.width = "135.25px";
    element.style.height = "68.5px";
    element.style.writingMode = "vertical-rl";
  });
  const size = { width: 135.25, height: 68.5 };
  async function expectPath({ clipPath }) {
    // CSSOM serializes SVG path data with browser-specific spacing and precision.
    await page.waitForFunction(path => {
      const expected = document.createElement("div").style;
      expected.clipPath = path;
      return expected.clipPath && document.querySelector("#surface").style.clipPath === expected.clipPath;
    }, clipPath);
  }
  const hitsCorner = () => surface.evaluate(element => document.elementFromPoint(1, 1) === element);
  await expectPath(roundedRectangle({ ...size, cornerRadius: 20 }));
  assert.equal(await hitsCorner(), false);
  const replacement = { cornerRadii: { topTrailing: 18 } };
  await page.evaluate(shape => window.clip.update(shape), replacement);
  await expectPath(unevenRoundedRectangle({ ...size, ...replacement }));
  assert.equal(await hitsCorner(), true);
  await surface.evaluate((element, shape) => {
    // Simulate an app switching both layout and shape in a single render.
    element.style.width = "152.75px";
    window.clip.update(shape);
  }, replacement);
  await expectPath(unevenRoundedRectangle({ ...size, width: 152.75, ...replacement }));
  await surface.evaluate(element => {
    window.clip.dispose();
    element.style.width = "132px";
    window.clip.update({ cornerRadius: 30 });
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await surface.evaluate(element => element.style.clipPath), "");
});

browserTest("theme changes and media preferences propagate to computed descendant styles", async page => {
  await page.evaluate(async () => {
    const { applyEnvironment, observeEnvironment } = await import("/dist/environment.js");
    const scope = document.querySelector("#surface");
    document.querySelector("#child").style.cssText = `
      color: var(--ui-primary);
      animation-duration: var(--ui-animation-duration);
      backdrop-filter: var(--ui-backdrop-filter)`;
    applyEnvironment(scope, { theme: "classic" });
    window.watch = () => observeEnvironment(scope, { layoutDirection: "rightToLeft" });
  });
  const styles = () => page.locator("#child").evaluate(child => {
    const style = getComputedStyle(child);
    return [child.parentElement.dataset.uiTheme, style.direction, style.colorScheme,
      style.color, style.animationDuration, style.backdropFilter !== "none"];
  });
  assert.deepEqual(await styles(), ["classic", "ltr", "light", "rgb(0, 0, 0)", "0.18s", false]);
  await page.evaluate(() => { window.stopWatching = window.watch(); });
  assert.deepEqual(await styles(), ["liquidGlass", "rtl", "light", "rgb(0, 0, 0)", "0.24s", true]);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.waitForFunction(() => {
    const style = getComputedStyle(document.querySelector("#child"));
    return style.colorScheme === "dark" && style.animationDuration === "0s";
  });
  const reduced = ["liquidGlass", "rtl", "dark", "rgb(255, 255, 255)", "0s", true];
  assert.deepEqual(await styles(), reduced);
  await page.evaluate(() => {
    window.stopWatching();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      window.mediaChanged = true;
    }, { once: true });
  });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.waitForFunction(() => window.mediaChanged);
  assert.deepEqual(await styles(), reduced);
});

browserTest("mouse drag captures outside the surface, releases and detaches", async page => {
  await page.locator("#surface").evaluate(async element => {
    const { attachDragGesture } = await import("/dist/pointer.js");
    window.calls = [];
    window.detach = attachDragGesture(element, {
      onTap: () => window.calls.push("tap"),
      onChanged: (value, event) => window.calls.push([
        "move", value.translation, event.isTrusted, element.hasPointerCapture(event.pointerId),
      ]),
      onEnded: (value, event) => window.calls.push([
        "end", value.translation, element.hasPointerCapture(event.pointerId),
      ]),
      onCancelled: () => window.calls.push("cancel"),
    });
  });
  const calls = () => page.evaluate(() => window.calls);
  await page.mouse.click(20, 20);
  await page.mouse.down();
  await page.mouse.move(23, 24);
  assert.deepEqual(await calls(), ["tap"]);
  await page.mouse.move(220, 80);
  await page.mouse.up();
  assert.deepEqual(await calls(), [
    "tap", ["move", { x: 200, y: 60 }, true, true], ["end", { x: 200, y: 60 }, false],
  ]);
  await page.mouse.move(20, 20);
  await page.mouse.down();
  await page.evaluate(() => window.detach());
  await page.mouse.up();
  await page.mouse.click(20, 20);
  assert.deepEqual((await calls()).slice(3), ["cancel"]);
});

browserTest("native buttons inside a drag surface keep mouse, touch and keyboard activation", async page => {
  await page.locator("#surface").evaluate(async element => {
    const { attachDragGesture } = await import("/dist/index.js");
    element.innerHTML = "<button><span>Open</span></button>";
    window.actions = [];
    element.querySelector("button").onclick = () => window.actions.push("activate");
    window.detach = attachDragGesture(element, {
      axis: "horizontal",
      onEnded: () => window.actions.push("drag"),
    });
  });
  const label = page.locator("button span");
  await label.click();
  await label.tap();
  await page.locator("button").press("Enter");
  await label.hover();
  await page.mouse.down();
  await page.mouse.move(180, 10, { steps: 3 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => {
    window.detach();
    return window.actions;
  }), ["activate", "activate", "activate", "drag"]);
});

browserTest("removing the pressed child cannot lock out the next drag", async page => {
  const surface = page.locator("#surface");
  await surface.evaluate(async el => {
    const { attachDragGesture } = await import("/dist/index.js");
    el.innerHTML = "<button>Dismiss</button>";
    window.events = [];
    window.detach = attachDragGesture(el, {
      onEnded: () => window.events.push("ended"),
      onCancelled: () => window.events.push("cancelled"),
    });
  });
  await page.locator("button").hover();
  await page.mouse.down();
  await page.locator("button").evaluate(button => button.remove());
  await page.mouse.move(240, 80);
  await page.mouse.up();
  await page.mouse.move(30, 30);
  await page.mouse.down();
  await page.mouse.move(90, 30);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => {
    const events = window.events.slice();
    window.detach();
    return events;
  }), ["cancelled", "ended"]);
});

browserTest("retarget the rendered spring without losing release velocity or leaving stale effects", async page => {
  const result = await page.locator("#surface").evaluate(async el => {
    const { attachMotion, Spring } = await import("/dist/index.js");
    el.style.translate = "9px";
    const motion = attachMotion(el, { property: "translateX", initialValue: 5, spring: Spring.snappy() });
    motion.set(18, 240);
    const first = motion.animate(310);
    const [effect] = el.getAnimations();
    effect.pause();
    await effect.ready;
    effect.currentTime = 85;
    const before = motion.sample();
    const x0 = el.getBoundingClientRect().left;
    const reverse = motion.animate(-50);
    const after = motion.sample();
    const x1 = el.getBoundingClientRect().left;
    const [next] = el.getAnimations();
    next.finish();
    const resolutions = await Promise.all([first, reverse]);
    const end = motion.sample();
    const x2 = el.getBoundingClientRect().left;
    const playing = motion.isAnimating;
    motion.dispose();
    return { before, after, x0, x1, resolutions, end, x2, playing, pending: el.getAnimations().length,
      restored: el.getBoundingClientRect().left };
  });
  assert.deepEqual(result.resolutions, ["interrupted", "finished"]);
  assert.ok(result.before.velocity > 0);
  assert.equal(result.after.velocity, result.before.velocity);
  assert.equal(result.after.value, result.before.value);
  assert.ok(Math.abs(result.x0 - result.before.value) < 0.07);
  assert.ok(Math.abs(result.x0 - result.x1) < 0.07);
  assert.deepEqual(result.end, { value: -50, velocity: 0, acceleration: 0 });
  assert.equal(result.x2, -50);
  assert.equal(result.pending, 0);
  assert.equal(result.playing, false);
  assert.equal(result.restored, 9);
});

browserTest("external cancellation keeps the new destination, including before the cancel event", async page => {
  const states = await page.locator("#surface").evaluate(async el => {
    const { attachMotion } = await import("/dist/index.js");
    const motion = attachMotion(el, { property: "translateX", initialValue: 200 });
    const result = motion.animate(0, { initialVelocity: -400 });
    const [effect] = el.getAnimations();
    effect.pause();
    await effect.ready;
    effect.currentTime = 150;
    const before = motion.sample().value;
    effect.cancel();
    const immediate = motion.sample().value;
    const rendered = el.getBoundingClientRect().left;
    const outcome = await result;
    const settled = motion.sample().value;
    motion.dispose();
    return { before, immediate, rendered, outcome, settled };
  });
  assert.ok(states.before < 200 && states.before > 0);
  assert.equal(states.immediate, 0);
  assert.equal(states.rendered, 0);
  assert.equal(states.outcome, "interrupted");
  assert.equal(states.settled, 0);
});

browserTest("a drag can grab a settling overshoot and reverse without a jump", async page => {
  const surface = page.locator("#surface");
  await surface.evaluate(async el => {
    const { attachMotion, attachSnapDrag, Spring } = await import("/dist/index.js");
    el.style.translate = "8px";
    window.motion = attachMotion(el, { property: "translateX", initialValue: 0, spring: Spring.snappy() });
    window.targets = [];
    window.detach = attachSnapDrag(el, {
      motion: window.motion, snapPoints: [0, 100], limit: 40,
      onTarget(target) {
        window.targets.push(target);
        // Pause in the release event so even a slow driver can seek before completion.
        el.getAnimations()[0].pause();
      },
    });
  });
  const left = () => surface.evaluate(el => el.getBoundingClientRect().left);
  await page.mouse.move(20, 20);
  await page.mouse.down();
  await page.mouse.move(920, 20);
  assert.ok(Math.abs(await left() - (100 + 800 / Math.hypot(1, 800 / 40))) < 0.02);
  await page.mouse.up();
  const before = await surface.evaluate(async el => {
    const [effect] = el.getAnimations();
    await effect.ready;
    effect.currentTime = 60;
    return el.getBoundingClientRect().left;
  });
  assert.ok(before > 100);
  await page.mouse.move(Math.round(before) + 20, 20);
  await page.mouse.down();
  assert.ok(Math.abs(await left() - before) < 0.07);
  assert.equal(await surface.evaluate(el => el.getAnimations().length), 0);
  await page.mouse.move(40, 20);
  assert.ok(Math.abs(await left() - 20) < 0.6);
  await page.mouse.up();
  await surface.evaluate(el => el.getAnimations()[0].finish());
  await page.waitForFunction(() => !window.motion.isAnimating);
  assert.equal(await left(), 0);
  assert.deepEqual(await surface.evaluate(el => {
    window.detach();
    window.motion.dispose();
    return [window.targets, el.getAnimations().length, el.getBoundingClientRect().left];
  }), [[100, 0], 0, 8]);
});

browserTest("changing reduced motion while settling finishes promptly and bypasses later playback", async page => {
  await page.locator("#surface").evaluate(async el => {
    const { attachMotion } = await import("/dist/index.js");
    window.motion = attachMotion(el, { property: "opacity", initialValue: 0 });
    window.transition = window.motion.animate(1);
    el.getAnimations()[0].pause();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => !window.motion.isAnimating);
  const result = await page.locator("#surface").evaluate(async el => {
    const finish = await window.transition;
    const next = window.motion.animate(0.25);
    const count = el.getAnimations().length;
    const value = getComputedStyle(el).opacity;
    window.motion.dispose();
    return [finish, await next, count, value];
  });
  assert.deepEqual(result, ["finished", "finished", 0, "0.25"]);
});

browserTest("matched corners follow responsive artwork and remain continuous on reversal", async page => {
  await page.addStyleTag({content:`
    #thumb { width:34px; height:34px; border-radius:8px }
    #surface { width:320px; height:220px; position:relative; border-radius:21px; overflow:hidden }
    @media(max-width:600px) {
      #thumb { width:30px; height:30px; border-radius:7px }
      #surface { width:240px; height:270px; border-radius:16px }
    }`});
  await page.evaluate(async () => {
    const { matchedGeometryEffect } = await import("/dist/matched.js");
    const { attachContinuousShape } = await import("/dist/continuous-shape.js");
    const { attachAutomaticCorners } = await import("/dist/automatic-corners.js");
    const thumb = document.createElement("div");
    thumb.id = "thumb";
    document.body.prepend(thumb);
    const destination = document.querySelector("#surface");
    const automatic = attachAutomaticCorners(destination);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const mask = attachContinuousShape(destination, {layer:"content"});
    const match = matchedGeometryEffect(destination, thumb);
    window.artwork = { destination, match, mask, automatic };
  });
  async function inspect(from, to) {
    const samples = await page.evaluate(async () => {
      const { destination, match } = window.artwork;
      const samples = [];
      match.refresh();
      for (const p of [0, .68, .25, .68, 1]) {
        match.set(p);
        await new Promise(requestAnimationFrame);
        const mask = getComputedStyle(destination.firstChild).clipPath;
        const box = destination.getBoundingClientRect();
        // The continuous shoulder starts 1.528665 radii from the corner.
        // Measure in visible coordinates after the nonuniform zoom.
        const firstX = Number(mask.match(/M\s*([\d.]+)/i)?.[1]);
        samples.push({ p, segments:(mask.match(/C/gi) || []).length,
          extent:firstX * box.width / destination.offsetWidth,
          host:getComputedStyle(destination).clipPath });
      }
      return samples;
    });
    for (const {p,segments,extent,host} of samples) {
      assert.equal(host, "none", "Outer shadow must stay unclipped");
      assert.equal(segments, 12, "Each corner needs three cubic segments");
      assert.ok(Math.abs(extent - (from + p * (to - from)) * 1.528665) < .01, JSON.stringify(samples));
    }
  }
  await inspect(8,21);
  await page.setViewportSize({width:390, height:844});
  await inspect(7,16);
  assert.deepEqual(await page.evaluate(() => {
    const { destination, match, mask, automatic } = window.artwork;
    match.dispose();
    mask.dispose();
    const resumed = getComputedStyle(destination).clipPath.startsWith("path(");
    automatic.dispose();
    return [destination.style.transform, destination.style.borderRadius, getComputedStyle(destination).overflow,
      destination.firstChild.id, resumed, getComputedStyle(destination).clipPath];
  }), ["", "", "hidden", "child", true, "none"]);
});

browserTest("matched geometry respects explicit clip radii and restores inline ownership", async page => {
  const result = await page.evaluate(async () => {
    const { attachRoundedClip } = await import("/dist/clip.js");
    const { matchedGeometryEffect } = await import("/dist/matched.js");
    const source = document.createElement("div");
    document.body.prepend(source);
    source.style.cssText = "width:60px;height:48px;border-radius:2px";
    const destination = document.querySelector("#surface");
    const clip = attachRoundedClip(source, {cornerRadius:12});
    const cover = attachRoundedClip(destination, {cornerRadius:18});
    const match = matchedGeometryEffect(destination,source);
    match.set(.5);
    const first = parseFloat(destination.style.borderTopLeftRadius);
    clip.update({cornerRadius:10});
    match.refresh();
    const second = parseFloat(destination.style.borderTopLeftRadius);
    clip.update({ cornerRadii:{topLeading:14,bottomLeading:3}, layoutDirection:"rightToLeft" });
    cover.update({ cornerRadii:{topLeading:20,bottomLeading:7} });
    match.refresh();
    const css = getComputedStyle(destination);
    const uneven = [css.borderTopLeftRadius, css.borderTopRightRadius,
      css.borderBottomRightRadius, css.borderBottomLeftRadius].map(value=>parseFloat(value)*.75);
    match.set(1);
    const endpoint = destination.style.clipPath;
    match.dispose();
    const original = destination.style.clipPath;
    clip.dispose();
    cover.dispose();
    return { first,second,uneven, restored:original.startsWith("path(") && endpoint === original,
      released:destination.style.clipPath };
  });
  assert.ok(Math.abs(result.first * .75 - 15) < .01);
  assert.ok(Math.abs(result.second * .75 - 14) < .01);
  for (const [index, radius] of [10,7,1.5,3.5].entries()) {
    assert.ok(Math.abs(result.uneven[index] - radius) < .01, result.uneven.join());
  }
  assert.ok(result.restored);
  assert.equal(result.released,"");
});

browserTest("matched geometry preserves exterior shadows and returns control to automatic corners", async page => {
  const samples = await page.evaluate(async () => {
    const { attachAutomaticCorners } = await import("/dist/automatic-corners.js");
    const { matchedGeometryEffect } = await import("/dist/matched.js");
    const thumb = document.createElement("div");
    document.body.prepend(thumb);
    thumb.style.cssText = "width:36px;height:36px;border-radius:8px";
    const destination = document.querySelector("#surface");
    destination.style.cssText = "border-radius:18px;box-shadow:inset 0 0 2px black,0 5px 12px black;overflow:hidden";
    destination.hidden = true;
    const rounded = attachAutomaticCorners(destination);
    const match = matchedGeometryEffect(destination, thumb);
    destination.hidden = false;
    match.refresh();
    const samples = [];
    for (const p of [0, .35, 1, .8, .1, 1]) {
      match.set(p);
      const css = getComputedStyle(destination);
      samples.push({ p, exterior:css.clipPath.includes("evenodd"),
        automatic:!destination.style.clipPath, radius:css.borderTopLeftRadius });
      await new Promise(requestAnimationFrame);
    }
    window.zoom = { match, rounded };
    return samples;
  });
  for (const {p, exterior, automatic, radius} of samples) {
    assert.ok(exterior, JSON.stringify(samples));
    assert.equal(automatic, p === 1, JSON.stringify(samples));
    if (automatic) assert.equal(radius,"18px");
  }
  for (const p of [.5, 1]) {
    await page.evaluate(p => window.zoom.match.set(p), p);
    const box = await page.locator("#surface").boundingBox();
    const png = await page.screenshot({ clip: { x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height) + 2, width: 1, height: 1 } });
    const red = await page.evaluate(async bytes => {
      const image = new Image();
      image.src = "data:image/png;base64," + bytes;
      await image.decode();
      const context = document.createElement("canvas").getContext("2d");
      context.drawImage(image,0,0);
      return context.getImageData(0,0,1,1).data[0];
    }, png.toString("base64"));
    assert.ok(red < 220, `Shadow clipped during zoom at progress ${p}`);
  }
  await page.evaluate(() => { window.zoom.match.dispose(); window.zoom.rounded.dispose(); });
});

browserTest("matched uneven CSS corners retain their individual paths through automatic handoff", async page => {
  const samples = await page.evaluate(async () => {
    const { attachAutomaticCorners } = await import("/dist/automatic-corners.js");
    const { matchedGeometryEffect } = await import("/dist/matched.js");
    const source = document.createElement("div");
    source.style.cssText = "width:48px;height:36px;border-radius:0 25% 8px 3px";
    document.body.prepend(source);
    const destination = document.querySelector("#surface");
    destination.style.borderRadius = "24px 6px 0 14px";
    const automatic = attachAutomaticCorners(destination);
    const match = matchedGeometryEffect(destination, source);
    const samples = [];
    for (const p of [0, .5, .9, .25, .999, 1, .5, 1]) {
      match.set(p);
      const css = getComputedStyle(destination);
      samples.push({ p, clip:css.clipPath, automatic:!destination.style.clipPath,
        radii:[css.borderTopLeftRadius, css.borderTopRightRadius,
          css.borderBottomRightRadius, css.borderBottomLeftRadius] });
      await new Promise(requestAnimationFrame);
    }
    match.dispose();
    automatic.dispose();
    return samples;
  });
  const coordinates = path => path.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi).map(Number);
  for (const {p,clip,automatic,radii} of samples) {
    const mix = (a,b) => b + (1 - p) * (a - b);
    const width = mix(48,120), height = mix(36,64);
    const sx = width / 120, sy = height / 64;
    const expected = [mix(0,24), mix(9,6), mix(8,0), mix(3,14)];
    assert.equal(automatic, p === 1);
    for (const [i,value] of radii.entries()) {
      const [rx,ry = rx] = coordinates(value);
      assert.ok(Math.abs(rx * sx - expected[i]) < .01, value);
      assert.ok(Math.abs(ry * sy - expected[i]) < .01, value);
    }
    const [topLeading, topTrailing, bottomTrailing, bottomLeading] = expected;
    const visiblePath = unevenRoundedRectangle({width,height,
      cornerRadii:{topLeading,topTrailing,bottomTrailing,bottomLeading}}).svgPath;
    const local = coordinates(clip), visible = coordinates(visiblePath);
    assert.equal(local.length, visible.length, clip);
    for (const [index,value] of local.entries()) {
      assert.ok(Math.abs(value * (index % 2 ? sy : sx) - visible[index]) < .02,
        `Corner control ${index} shifted at progress ${p}`);
    }
  }
});
