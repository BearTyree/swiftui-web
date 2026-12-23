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
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
});
after(async () => { await browser?.close(); });

// Only the public package and an empty document. No application styles,
// transition callbacks or explicit wiring between the two bindings.
async function fixture(t, reducedMotion) {
  const page = await browser.newPage({ reducedMotion, viewport:{width:1100,height:740} });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(5000);
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType:"text/html", body:'<!doctype html><body style="margin:0;height:100vh"></body>' });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { Button, Group, ScrollView, FullScreenCover, Inspector, NavigationSplitView,
      mountView, attachMatchedPresentation, attachInspector } = await import("/dist/index.js");
    const source = Group({style:"width:44px;height:44px"}, "Info");
    const trigger = Button({id:"card"}, source);
    const destination = Group({style:"width:320px;height:320px"}, "Detail");
    const toggle = Button({id:"toggle"}, "Show inspector");
    const close = Button({id:"close"}, "Close inspector");
    const list = ScrollView({style:"height:120px"}, Group({style:"height:1200px"}, "Details"));
    const inspector = Inspector({id:"inspector"}, close, list);
    const owner = FullScreenCover({}, toggle, destination);
    const split = NavigationSplitView({sidebar:Group({}, "Sidebar"),detail:Group({}, trigger),inspector});
    const screen = mountView(document.body,split,owner);
    const pane = attachInspector(inspector,{owner,triggers:[toggle],closeButton:close});
    const cover = attachMatchedPresentation(owner,{trigger,source,destination});
    trigger.focus();
    await cover.present();
    toggle.click();
    await Promise.all(inspector.getAnimations().map(animation => animation.finished));
    window.fixture = {screen,pane,cover,split,owner,inspector,list};
  });
  return page;
}

test("the inspector animates before closing and restores focus in its cover", async t => {
  const page = await fixture(t,"no-preference");
  const mid = await page.evaluate(() => {
    const {inspector,owner} = window.fixture;
    document.querySelector("#close").click();
    const fade = inspector.getAnimations().find(a => a.transitionProperty === "opacity");
    if (fade) fade.currentTime = fade.effect.getComputedTiming().duration / 2;
    return {open:inspector.open, nested:owner.contains(inspector), alpha:Number(getComputedStyle(inspector).opacity)};
  });
  assert.ok(mid.open && mid.nested && mid.alpha > 0 && mid.alpha < 1, JSON.stringify(mid));
  await page.locator("#inspector").waitFor({state:"hidden"});
  assert.equal(await page.evaluate(() => document.activeElement.id),"toggle");
});

for (const motion of ["no-preference","reduce"]) {
  test("the inspector returns to its split column without a second slide (" + motion + ")", async t => {
    const page = await fixture(t,motion);
    const result = await page.evaluate(async () => {
      const {screen,pane,cover,split,owner,inspector,list} = window.fixture;
      list.scrollTop = 76;
      const frames = [];
      const dismissal = cover.dismiss();
      do {
        await new Promise(requestAnimationFrame);
        const {x,width} = inspector.getBoundingClientRect();
        frames.push({ x,width, docked:split.contains(inspector), open:owner.open });
        if (frames.length > 240) throw Error("Cover did not close");
      } while (owner.open || frames.length < 3 || split.getAnimations().length || inspector.getAnimations().length);
      await dismissal;
      const state = { frames, scroll:list.scrollTop, focus:document.activeElement.id, open:inspector.open };
      pane.dispose();
      cover.dispose();
      screen.dispose();
      return state;
    });
    const docked = result.frames.filter(frame => frame.docked);
    assert.ok(docked.length);
    if (motion !== "reduce") assert.ok(docked[0].open,"The pane should transfer before the cover disappears");
    const final = docked.at(-1);
    assert.ok(final.width > 0 && Math.abs(final.x + final.width - 1100) < 1, JSON.stringify(final));
    const shift = docked.find(frame => Math.abs(frame.x - final.x) > 1 || Math.abs(frame.width - final.width) > 1);
    assert.equal(shift,undefined,"Unexpected second slide " + JSON.stringify(shift));
    assert.ok(result.open);
    assert.equal(result.scroll,76);
    assert.equal(result.focus,"card");
  });
}
