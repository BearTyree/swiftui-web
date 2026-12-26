import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

test("Picker uses native selection, arrow keys, change events and form reset", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{width:320,height:540}, hasTouch:true });
  page.setDefaultTimeout(5000);
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType:"text/html", body:"<!doctype html><form></form>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    const { Picker, mountView } = await import("/dist/index.js");
    const picker = Picker({
      "aria-label":"Spring", name:"spring", value:"smooth", cornerRadius:12,
      style:"--ui-picker-tint:#123456;--ui-picker-ink:white",
    }, [
      {label:"Smooth", value:"smooth"},
      {label:"Snappy", value:"snappy", disabled:true},
      {label:"Bouncy", value:"bouncy"},
    ]);
    window.changes = [];
    picker.addEventListener("change", event => changes.push(event.target.value));
    mountView(document.forms[0], picker);
  });
  const group = page.getByRole("radiogroup", {name:"Spring"});
  const smooth = group.getByRole("radio", {name:"Smooth"});
  const bouncy = group.getByRole("radio", {name:"Bouncy"});
  const selected = () => page.evaluate(() => new FormData(document.forms[0]).get("spring"));
  assert.equal(await selected(), "smooth");
  assert.ok(await group.getByRole("radio", {name:"Snappy"}).isDisabled());
  // WebKit on macOS uses Option-Tab to enter controls in its reduced tab order.
  const optionTab = process.platform === "darwin" && browser.browserType().name() === "webkit";
  await page.keyboard.press(optionTab ? "Alt+Tab" : "Tab");
  assert.equal(await smooth.evaluate(input => getComputedStyle(input.parentElement).outlineStyle), "solid");
  await page.keyboard.press("ArrowRight");
  assert.equal(await selected(), "bouncy");
  assert.ok(await bouncy.isChecked());
  assert.deepEqual(await bouncy.evaluate(input => {
    const style = getComputedStyle(input.parentElement);
    return [style.backgroundColor, style.color, style.borderRadius];
  }), ["rgb(18, 52, 86)", "rgb(255, 255, 255)", "9px"]);
  await group.getByText("Smooth").tap();
  await group.getByText("Bouncy").tap();
  await page.evaluate(() => document.forms[0].reset());
  assert.equal(await selected(), "smooth");
  assert.deepEqual(await page.evaluate(() => changes), ["bouncy","smooth","bouncy"]);
  assert.equal(await group.evaluate(node => node.offsetHeight), 44);
  assert.match(await group.evaluate(node => getComputedStyle(node).clipPath), /^path\(/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
});
