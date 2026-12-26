import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startVista } from "../tools/vista.mjs";

let browser, server, url;
const isWebKit = process.env.BROWSER === "webkit";
before(async () => {
  server = await startVista(0);
  url = `http://127.0.0.1:${server.address().port}/`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = isWebKit ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

async function open(t, width, height, options = {}) {
  const page = await browser.newPage({
    viewport: { width, height }, reducedMotion: "reduce", ...options,
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await page.locator("#film button[aria-current=true]").waitFor();
  await settle(page);
  return page;
}

async function settle(page) {
  // Wait through both the gesture spring and any follow-up caption transition.
  await page.waitForFunction(() => !document.getAnimations().some(animation =>
    (animation.pending || animation.playState === "running") &&
    Number.isFinite(animation.effect?.getComputedTiming().endTime)));
}

async function title(page, differentFrom = "") {
  await page.waitForFunction(previous => {
    const value = document.querySelector("#title")?.textContent.trim();
    return value && value !== previous;
  }, differentFrom);
  await settle(page);
  return (await page.locator("#title").textContent()).trim();
}

async function drag(page, from, to) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width * from, height / 2);
  await page.mouse.down();
  await page.mouse.move(width * to, height / 2, { steps: 8 });
  await page.mouse.up();
}

test("desktop click, mouse drag, arrows and filmstrip select the same photos", async t => {
  const page = await open(t, 1440, 900, { reducedMotion: "no-preference" });
  const first = await title(page);
  await page.click("#next");
  const second = await title(page, first);
  const index = await page.locator("#film button").evaluateAll(buttons =>
    buttons.findIndex(button => button.getAttribute("aria-current") === "true"));
  assert.ok(index >= 0);
  await drag(page, 0.24, 0.76);
  assert.equal(await title(page, second), first);
  await page.keyboard.press("ArrowRight");
  assert.equal(await title(page, first), second);
  await page.click("#previous");
  assert.equal(await title(page, second), first);
  const thumbnail = page.locator("#film button").nth(index);
  await thumbnail.click();
  assert.equal(await title(page, first), second);
  assert.equal(await thumbnail.getAttribute("aria-current"), "true");
  assert.equal(await page.locator("#film button[aria-current=true]").count(), 1);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await title(page, second), first);
  await page.click("#focus");
  await page.locator("body[data-focus=true]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("body[data-focus=true]").waitFor({ state: "detached" });
});

test("horizontal trackpad momentum advances once, Shift+wheel reverses, vertical wheel is untouched", async t => {
  const page = await open(t, 1170, 810);
  const first = await title(page);
  await page.click("#next");
  const second = await title(page, first);
  await page.click("#previous");
  assert.equal(await title(page, second), first);
  await page.mouse.move(540, 320);
  await page.evaluate(() => {
    window.addEventListener("wheel", e => { window.verticalWasCancelled = e.defaultPrevented; }, { once: true });
  });
  await page.mouse.wheel(0, 140);
  await page.waitForFunction(() => window.verticalWasCancelled !== undefined);
  assert.equal(await page.evaluate(() => window.verticalWasCancelled), false);
  assert.equal(await title(page), first);
  for (const dx of [110, 105, 70, 30]) await page.mouse.wheel(dx, 0);
  // A quiet gap separates the trackpad's inertial tail from the next stroke.
  await page.waitForTimeout(240);
  assert.equal(await title(page, first), second);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Shift");
  assert.equal(await title(page, second), first);
});

test("favorite survives a reload, search selects a result and modal keys stay local", async t => {
  const page = await open(t, 1040, 800);
  const first = await title(page);
  const favorite = page.locator("#favorite");
  await favorite.click();
  assert.equal(await favorite.getAttribute("aria-pressed"), "true");
  await page.reload();
  await page.locator("#favorite[aria-pressed=true]").waitFor();
  const collection = page.locator("#collection");
  await page.click("#favorites");
  await collection.waitFor();
  const results = page.locator("#results button");
  await results.first().waitFor();
  assert.equal(await results.count(), 1);
  await results.first().click();
  await collection.waitFor({ state: "hidden" });
  assert.equal(await title(page), first);
  await favorite.click();
  assert.equal(await favorite.getAttribute("aria-pressed"), "false");
  await page.click("#library");
  await collection.waitFor();
  assert.equal(await results.count(), 32);
  await page.keyboard.press("Escape");
  await collection.waitFor({ state: "hidden" });
  await page.click("#search");
  await page.fill("#query", "no-such-location-123");
  await results.first().waitFor({ state: "hidden" });
  await page.keyboard.press("ArrowRight");
  assert.equal(await title(page), first);
  const target = first === "Tunnel View" ? "Glacier Point" : "Tunnel View";
  await page.fill("#query", target);
  await results.first().waitFor();
  await results.first().click();
  await collection.waitFor({ state: "hidden" });
  assert.equal(await title(page, first), target);
});

test("mouse navigation works at phone width and touch controls survive landscape rotation", async t => {
  const narrow = await open(t, 380, 790);
  const first = await title(narrow);
  await drag(narrow, 0.78, 0.22);
  const second = await title(narrow, first);
  await narrow.click("#previous");
  assert.equal(await title(narrow, second), first);
  const phone = await open(t, 390, 844, { hasTouch: true, isMobile: true });
  await phone.tap("#favorite");
  await phone.setViewportSize({ width: 844, height: 390 });
  await settle(phone);
  assert.equal(await phone.locator("#favorite").getAttribute("aria-pressed"), "true");
  await phone.tap("#info");
  await phone.locator("#details").waitFor();
  await phone.keyboard.press("Escape");
  await phone.locator("#details").waitFor({ state: "hidden" });
  for (const page of [narrow, phone]) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(await page.locator("#title").evaluate(element => {
      const r = element.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    }));
  }
});

for (const [width, height] of [[390, 844], [1024, 768]]) {
  test(`touch cancellation, swipe, mouse handoff and sheet dismissal at ${width}px`, { skip: isWebKit }, async t => {
    const page = await open(t, width, height, {
      hasTouch: true, isMobile: true, reducedMotion: "no-preference",
    });
    const session = await page.context().newCDPSession(page);
    function touch(type, x, y) {
      return session.send("Input.dispatchTouchEvent", {
        type, touchPoints: x === undefined ? [] : [{ x, y, id: 1, force: 0.5 }],
      });
    }
    const first = await title(page);
    const center = page.locator("#track > img:nth-child(2)");
    const initial = (await center.boundingBox()).x;
    await touch("touchStart", width * 0.75, height / 2);
    await touch("touchMove", width * 0.55, height / 2);
    await touch("touchMove", width * 0.38, height / 2);
    assert.ok((await center.boundingBox()).x < initial - width * 0.1, "photo follows the finger before release");
    await touch("touchCancel");
    await page.waitForFunction(x =>
      Math.abs(document.querySelector("#track > img:nth-child(2)").getBoundingClientRect().x - x) < 1, initial);
    assert.equal(await title(page), first);
    await touch("touchStart", width * 0.75, height / 2);
    for (const x of [0.66, 0.5, 0.35, 0.19]) await touch("touchMove", width * x, height / 2);
    await touch("touchEnd");
    const second = await title(page, first);
    await page.click("#previous");
    assert.equal(await title(page, second), first);
    await drag(page, 0.76, 0.24);
    assert.equal(await title(page, first), second);
    await page.tap("#info");
    const sheet = page.locator("#details");
    await sheet.waitFor();
    await settle(page);
    const grip = await sheet.locator(".handle").boundingBox();
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    await touch("touchStart", x, y);
    for (const f of [0.1, 0.35, 0.6, 0.9]) await touch("touchMove", x, y + f * (height - y));
    await touch("touchEnd");
    await sheet.waitFor({ state: "hidden" });
    assert.equal(await title(page), second);
  });
}

test("the strip scrolls independently with wheel, mouse drag and touch", async t => {
  // WebKit's mobile emulation has no mouse.wheel injection. Keep the same
  // narrow layout and touch support in a desktop WebKit context.
  const page = await open(t, 390, 844, {hasTouch: true, isMobile: !isWebKit});
  const strip = page.locator("#film");
  const first = await title(page);
  const { x, y, width, height } = await strip.boundingBox();
  const middle = y + height / 2;
  const check = async () => {
    await page.waitForFunction(() => document.querySelector("#film").scrollLeft > 32);
    assert.equal(await title(page), first);
    await strip.evaluate(el => { el.scrollLeft = 0; });
  };
  await page.mouse.move(x + width / 2, middle);
  await page.mouse.wheel(0, 130);
  await check();
  await page.mouse.move(x + width * .88, middle);
  await page.mouse.down();
  await page.mouse.move(x + 30, middle, {steps: 10});
  await page.mouse.up();
  await check();
  if (isWebKit) return; // CDP dispatch requires Chromium.
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i <= 12; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: i === 0 ? "touchStart" : i === 12 ? "touchEnd" : "touchMove",
      touchPoints: i === 12 ? [] : [{x: x + width * .88 - i * 12, y: middle, id: 1}],
    });
  }
  await check();
});

test("vertical wheel scrolling is opt-in and releases the page at either edge", async t => {
  const page = await open(t, 640, 800);
  const results = await page.evaluate(async () => {
    const {attachScrollDrag} = await import("/dist/index.js");
    const row = document.createElement("div");
    row.style.cssText = "overflow:auto;width:100px;line-height:20px";
    row.innerHTML = '<div style="width:400px;height:16px"></div>';
    document.body.append(row);
    const wheel = options => {
      const event = new WheelEvent("wheel", {cancelable:true, deltaY:40, ...options});
      row.dispatchEvent(event);
      return [event.defaultPrevented, row.scrollLeft];
    };
    const native = attachScrollDrag(row);
    const initial = wheel({});
    native();
    const dispose = attachScrollDrag(row, {verticalWheel:true});
    const values = [initial, wheel({deltaY:-40}), wheel({ctrlKey:true}), wheel({shiftKey:true}),
      wheel({deltaX:50}), wheel({deltaMode:1, deltaY:2}), wheel({deltaMode:2, deltaY:1}),
      wheel({deltaY:300}), wheel({}), wheel({deltaY:-40})];
    row.dir = "rtl";
    row.scrollLeft = 0;
    values.push(wheel({}));
    dispose();
    values.push(wheel({}));
    row.remove();
    return values;
  });
  assert.deepEqual(results, [[false,0], [false,0], [false,0], [false,0], [false,0],
    [true,40], [true,140], [true,300], [false,300], [true,260], [true,-40], [false,-40]]);
});

test("rapid presses and interrupted page turns keep the title, image and favorite in sync", async t => {
  const page = await open(t, 1280, 820, { reducedMotion: "no-preference" });
  const first = await title(page);
  await page.evaluate(() => {
    const press = id => document.getElementById(id).click();
    press("favorite");
    press("favorite");
    press("next");
    press("next");
    press("previous");
  });
  await title(page, first);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await title(page), first);
  assert.equal(await page.locator("#favorite").getAttribute("aria-pressed"), "false");
  const photo = await page.locator("#track img").nth(1).getAttribute("src");
  assert.equal(await page.locator("#film [aria-current=true] img").getAttribute("src"), photo);
  assert.equal(await page.locator("#film [aria-current=true]").count(), 1);
});
