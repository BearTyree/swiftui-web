import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

let browser, server;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  server = await startVista(0);
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function fixture(t) {
  const page = await browser.newPage({ viewport: { width: 500, height: 520 }, reducedMotion: "no-preference" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route("**/fixture", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><style>
      body { margin:40px; background:#222 }
      main > * { display:grid; place-items:center; width:200px; height:48px; border:0;
        padding:0; margin-bottom:16px; font:16px system-ui; --glass-tint:#303030; color:white }
    </style><main>
      <button id="control" style="transform:translateX(5px); scale:1!important"><span>Listen</span></button>
      <a id="link" href="#play">Play</a><div id="panel">Panel</div>
      <button id="quiet">Quiet</button><div id="custom">Custom</div><button id="spring">Open</button>
    </main>`,
  }));
  await page.goto(`http://127.0.0.1:${server.address().port}/fixture`);
  await page.evaluate(async () => {
    const { attachGlassSurface } = await import("/dist/backdrop.js");
    const { attachButtonStyle } = await import("/dist/button.js");
    const control = document.getElementById("control");
    window.surface = id => document.getElementById(id).firstElementChild;
    window.matrix = id => new DOMMatrix(getComputedStyle(surface(id)).transform);
    window.idle = id => getComputedStyle(surface(id)).transform === "none" &&
      !getComputedStyle(surface(id), "::after").backgroundImage.includes("radial-gradient");
    window.binding = attachGlassSurface(control);
    window.clicks = 0;
    control.addEventListener("click", () => window.clicks++);
    for (const id of ["link", "panel", "quiet", "custom", "spring"]) {
      attachGlassSurface(document.getElementById(id), {
        artwork: false, interactive: id === "quiet" ? false : id === "custom" ? true : undefined,
      });
    }
    attachButtonStyle(document.getElementById("spring"));
    window.send = (type, init = {}) => control.dispatchEvent(new PointerEvent(type, {
      pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true,
      clientX: 145, clientY: 64, ...init,
    }));
  });
  return page;
}

const nextPaint = page => page.evaluate(() =>
  new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test("hover follows the pointer, dragging stretches the whole lens and release restores it", async t => {
  const page = await fixture(t);
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 500;
    canvas.height = 520;
    const context = canvas.getContext("2d");
    context.fillStyle = "#3c4564";
    context.fillRect(0, 0, 500, 520);
    context.fillStyle = "#904850";
    context.fillRect(120, 0, 50, 520);
    const image = new Image();
    image.style.cssText = "position:absolute;top:0;left:0";
    image.src = canvas.toDataURL();
    await image.decode();
    document.body.prepend(image);
  });
  await page.waitForFunction(() => !surface("control").querySelector("canvas").hidden);
  const control = page.locator("#control");
  const before = await control.getAttribute("style");
  const label = await control.locator("span").boundingBox();
  await page.mouse.move(65, 64);
  await page.waitForFunction(() => getComputedStyle(surface("control"), "::after").backgroundImage
    .includes("radial-gradient"));
  assert.equal(await page.evaluate(() => getComputedStyle(surface("control")).transform), "none");
  await page.mouse.down();
  await page.waitForFunction(() => matrix("control").e < -.45);
  await page.mouse.move(210, 64);
  await page.waitForFunction(() => matrix("control").e > 2.5);
  const state = await page.evaluate(() => {
    const paint = surface("control");
    const a = paint.getBoundingClientRect(), canvas = paint.querySelector("canvas");
    const b = canvas.getBoundingClientRect();
    return {
      alignment: ["x", "y", "width", "height"].map(k => Math.abs(a[k] - b[k])),
      alpha: canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3],
      width: a.width, tx: matrix("control").e,
      light: getComputedStyle(paint, "::before").backgroundImage.includes("radial-gradient"),
      rim: getComputedStyle(paint, "::after").clipPath !== "none",
    };
  });
  assert.ok(state.alignment.every(value => value < .1), JSON.stringify(state));
  assert.equal(state.alpha, 255);
  assert.ok(state.light && state.rim && state.tx < 4 && state.width > 200 && state.width < 203);
  assert.deepEqual(await control.locator("span").boundingBox(), label);
  await page.mouse.up();
  await page.mouse.move(390, 64);
  await page.waitForFunction(() => idle("control"));
  assert.equal(await page.evaluate(() => clicks), 1);
  assert.equal(await control.getAttribute("style"), before);
  await page.mouse.move(145, 64);
  await page.mouse.down();
  await page.mouse.move(470, 250);
  await page.waitForFunction(() => matrix("control").e > 2);
  await page.mouse.up();
  await page.waitForFunction(() => idle("control"));
  assert.equal(await page.evaluate(() => clicks), 1);
});

test("interaction defaults, opt out, native keyboard activation and existing button springs", async t => {
  const page = await fixture(t);
  for (const [id, expected] of [["panel", false], ["quiet", false], ["custom", true], ["link", true]]) {
    await page.locator("#" + id).hover();
    await page.mouse.down();
    if (expected) await page.waitForFunction(id => matrix(id).a > 1, id);
    else {
      await nextPaint(page);
      assert.equal(await page.evaluate(id => idle(id), id), true, id);
    }
    await page.mouse.up();
    await page.mouse.move(390, 64);
    await page.waitForFunction(id => idle(id), id);
  }
  await page.locator("#link").focus();
  await page.keyboard.down("Space");
  await nextPaint(page);
  assert.equal(await page.evaluate(() => idle("link")), true);
  await page.keyboard.up("Space");
  await page.locator("#control").focus();
  for (const key of ["Space", "Enter"]) {
    await page.keyboard.down(key);
    await page.waitForFunction(() => matrix("control").a > 1);
    await page.keyboard.up(key);
    await page.waitForFunction(() => idle("control"));
  }
  assert.equal(await page.evaluate(() => clicks), 2);
  await page.locator("#spring").focus();
  await page.keyboard.down("Space");
  await page.waitForFunction(() => matrix("spring").a > 1 &&
    Number(getComputedStyle(document.getElementById("spring")).scale) < .98);
  await page.keyboard.up("Space");
  await page.waitForFunction(() => idle("spring") && document.getElementById("spring").style.scale === "");
});

test("touch and pen pressure handle short taps, cancellation, scrolling and disablement", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(async () => {
    const stylus = { pointerType: "pen", pressure: .15 };
    const control = document.getElementById("control");
    const sync = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    send("pointerdown", { isPrimary: false });
    send("pointerdown", { button: 2 });
    send("pointerdown", { ctrlKey: true });
    await sync();
    const ignored = idle("control");
    const passive = send("pointerdown", stylus);
    await sync();
    send("pointercancel", { pointerId: 22 });
    const active = !idle("control");
    send("pointermove", { ...stylus, pressure: 1 });
    return { ignored, passive, active };
  });
  assert.deepEqual(result, { ignored: true, passive: true, active: true });
  await page.waitForFunction(() => matrix("control").a > 1.0058);
  await page.evaluate(() => send("pointermove", { pointerType: "pen", pressure: .1 }));
  await page.waitForFunction(() => matrix("control").a > 1 && matrix("control").a < 1.004);
  await page.evaluate(() => send("pointercancel"));
  assert.equal(await page.evaluate(() => idle("control")), true);
  for (const event of ["lostpointercapture", "pointercancel", "scroll", "blur", "disabled", "aria-disabled", "inert"]) {
    await page.evaluate(() => send("pointerdown"));
    await page.waitForFunction(() => matrix("control").a > 1);
    const cleared = await page.evaluate(async event => {
      const el = document.getElementById("control");
      if (event === "scroll") document.dispatchEvent(new Event("scroll"));
      else if (event === "blur") window.dispatchEvent(new Event("blur"));
      else if (event === "disabled" || event === "aria-disabled" || event === "inert") {
        const target = event === "disabled" ? el : el.parentElement;
        target.setAttribute(event, "true");
        await Promise.resolve();
        send("pointerdown");
        target.removeAttribute(event);
      } else send(event);
      return idle("control");
    }, event);
    assert.equal(cleared, true, event);
  }
  await page.evaluate(() => { send("pointerdown"); send("pointerup"); });
  await page.waitForFunction(() => matrix("control").a > 1);
  await page.waitForFunction(() => idle("control"));
});

test("changing accessibility settings and unmounting clear a stationary press", async t => {
  const page = await fixture(t);
  const preferences = [{ reducedMotion: "reduce" }, { contrast: "more" }];
  if (browser.browserType().name() === "chromium") preferences.push({ forcedColors: "active" });
  for (const preference of preferences) {
    await page.evaluate(() => send("pointerdown"));
    await page.waitForFunction(() => matrix("control").a > 1);
    await page.emulateMedia(preference);
    await page.waitForFunction(() => idle("control"));
    await page.evaluate(() => send("pointerdown"));
    await nextPaint(page);
    assert.equal(await page.evaluate(() => idle("control")), true);
    await page.emulateMedia({ reducedMotion: "no-preference", contrast: "no-preference", forcedColors: "none" });
    // WebKit updates previously created MediaQueryLists on the next paint.
    await nextPaint(page);
  }
  await page.evaluate(() => send("pointerdown"));
  await page.waitForFunction(() => matrix("control").a > 1);
  const clean = await page.evaluate(async () => {
    const paint = surface("control");
    binding.dispose();
    binding.dispose();
    send("pointerdown");
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return !paint.isConnected && !/--ui-glass-(deformation|light|glint)/.test(paint.style.cssText);
  });
  assert.equal(clean, true);
});
