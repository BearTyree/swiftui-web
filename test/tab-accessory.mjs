import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

test("a bound tab accessory changes rows, preserves selection and keeps Search reachable", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
  const errors = [];
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  const page = await browser.newPage({viewport:{width:375,height:760},hasTouch:true,reducedMotion:"no-preference"});
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType:"text/html", body:"<!doctype html><body></body>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { Group, ScrollView, State, SymbolImage, Tab, TabBar, Text, mountView, tabViewBottomAccessory } =
      await import("/dist/index.js");
    const symbol = () => SymbolImage([{shape:"circle",attributes:{cx:12,cy:12,r:8}}]);
    const home = Tab("Home","home",symbol()), saved = Tab("Saved","saved",symbol());
    const search = Tab("Search","search",symbol(),"search");
    const bar = TabBar({},home,saved,search);
    const accessory = Group({},Text("Status"));
    const scrollView = ScrollView({style:"height:560px"},Group({style:"height:1500px"}));
    const selection = new State("home"), events = [];
    const host = tabViewBottomAccessory(bar,accessory,{
      scrollView,selection:selection.projectedValue,tabBarMinimizeBehavior:"onScrollDown",
      onSelect:(value,repeated) => events.push([value,repeated]),
    });
    const screen = mountView(document.body,scrollView,host);
    window.fixture = {screen,host,bar,accessory,scrollView,selection,events,home,saved,search};
  });
  async function checkLayout(minimized, animate = true) {
    await page.waitForFunction(expected => window.fixture.host.hasAttribute("data-minimized") === expected,minimized);
    const frames = await page.evaluate(async animate => {
      const {host,bar,accessory,search} = window.fixture;
      const read = () => [bar,accessory,search].map(node => node.getBoundingClientRect().toJSON());
      const frames = [];
      if (animate) {
        // Sample the whole transition, including the short interval where the
        // accessory could previously cross both buttons while changing rows.
        const fold = host.getAnimations().find(a => a.transitionProperty === "--ui-tab-placement");
        if (!fold) throw Error("Missing animated tab placement");
        fold.pause();
        const duration = fold.effect.getComputedTiming().duration;
        for (let i=0; i<60; i++) {
          fold.currentTime = duration * i / 60;
          frames.push(read());
        }
        fold.finish();
      }
      await Promise.all(host.getAnimations({subtree:true}).map(animation => animation.finished));
      return [...frames, read()];
    },animate);
    frames.forEach(([bar,accessory,search],i) => {
      assert.ok(bar.right < search.left && (accessory.bottom <= bar.top ||
        (bar.right < accessory.left && accessory.right < search.left)), "overlap at sample " + i);
    });
    if (animate) assert.ok(new Set(frames.map(([,a]) => a.top)).size > 3, "accessory should move between rows");
    const [bar,accessory,search] = frames.at(-1);
    assert.ok(bar.width > 0 && accessory.width > 0 && search.width > 0);
    assert.ok(bar.right < search.left && Math.abs(bar.top-search.top) < 1);
    assert.ok(Math.abs(search.width-search.height) < 1);
    if (minimized) {
      assert.ok(bar.right < accessory.left && accessory.right < search.left);
      assert.ok(Math.abs(bar.top-accessory.top) < 1 && Math.abs(bar.width-bar.height) < 1);
    } else {
      assert.ok(accessory.bottom < bar.top && Math.abs(accessory.left-bar.left) < 1);
      assert.ok(Math.abs(accessory.right-search.right) < 1);
    }
  }
  await checkLayout(false,false);
  async function checkSelectionShape() {
    await page.waitForFunction(() => {
      const {bar} = window.fixture;
      const {clipPath} = getComputedStyle(bar,"::before");
      if (!clipPath.startsWith("path(")) return false;
      // The path starts at the right edge. Twelve cubics distinguish the
      // continuous shoulders from a simple four-quadrant approximation.
      const coords = clipPath.match(/-?[0-9.]+(?:e[-+]?\d+)?/gi);
      const width = (bar.getBoundingClientRect().width - 8) / 2;
      return coords?.length >= 74 && Math.abs(Number(coords[0])-width) < .05;
    });
  }
  await checkSelectionShape();
  await page.setViewportSize({width:392,height:760});
  await checkSelectionShape();
  await page.evaluate(() => {
    const {selection,home,scrollView} = window.fixture;
    selection.wrappedValue = "saved";
    home.focus();
    scrollView.scrollTop = 100;
  });
  await checkLayout(true);
  assert.deepEqual(await page.evaluate(() => {
    const {home,saved,search} = window.fixture;
    return [document.activeElement === saved, saved.getAttribute("aria-current"), home.inert, search.inert];
  }),[true,"page",true,false]);
  await page.getByRole("button",{name:"Saved"}).tap();
  await checkLayout(false);
  assert.deepEqual(await page.evaluate(() => window.fixture.events),[]);
  await page.evaluate(() => { window.fixture.scrollView.scrollTop = 210; });
  await checkLayout(true);
  await page.getByRole("button",{name:"Search"}).tap();
  await checkLayout(false);
  assert.deepEqual(await page.evaluate(() => {
    const {selection,events,screen,home,host,search,bar} = window.fixture;
    const selected = search.getAttribute("aria-current");
    screen.dispose();
    home.click();
    return [selected,selection.wrappedValue,events,home.inert,host.querySelectorAll("canvas").length,
      document.querySelectorAll("body > *, style").length,bar.style.getPropertyValue("--ui-tab-selection-shape")];
  }),["page","search",[["search",false]],false,0,0,""]);
});
