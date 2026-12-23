import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";
import { Font, fontMetrics, fontStyle } from "../dist/typography.js";

let browser;
before(async () => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
});
after(() => browser?.close());

async function fixture(t) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route("http://fixture.test/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({ contentType:"text/html", body:"<!doctype html><body></body>" });
    if (!/^\/dist\/[\w-]+\.js$/.test(path)) return route.abort();
    return route.fulfill({ contentType:"text/javascript", path:fileURLToPath(new URL(".." + path, import.meta.url)) });
  });
  await page.goto("http://fixture.test/");
  await page.evaluate(async () => {
    window.ui = await import("/dist/index.js");
    window.metrics = node => {
      const style = getComputedStyle(node);
      return [parseFloat(style.fontSize), Math.round(parseFloat(style.lineHeight)), Number(style.fontWeight)];
    };
  });
  return page;
}

function preset(font) {
  return [font.size, font.lineHeight, fontStyle(font).fontWeight];
}

test("mounted text, labels, buttons and headings get semantic defaults without styling the page", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(() => {
    const { Text, Label, Button, Group, mountView } = ui;
    const plain = document.createElement("h1");
    document.body.append(plain);
    const before = metrics(plain);
    const body = [Text("Track"), Label({}, "Name"), Button("Play", () => {})];
    const headings = Array.from({length:6}, (_, i) => Text({as:"h" + (i + 1)}, "Section"));
    const screen = mountView(document.body, ...body, Group({}, ...headings));
    const values = [...body, ...headings].map(metrics);
    const family = getComputedStyle(body[0]).fontFamily;
    const after = metrics(plain);
    screen.dispose();
    return { values, family, before, after };
  });
  assert.deepEqual(result.after, result.before);
  assert.match(result.family, /system-ui/);
  assert.deepEqual(result.values, [
    Font.body, Font.body, Font.body, Font.largeTitle, Font.title, Font.title2, Font.title3,
    Font.headline, Font.subheadline,
  ].map(preset));
});

test("named presets override headings and inherit through controls while application CSS wins", async t => {
  const page = await fixture(t);
  await page.addStyleTag({ content:".custom { font:italic 500 19px/27px serif }" });
  const names = Object.keys(Font).filter(name => name !== "system");
  const result = await page.evaluate(names => {
    const { Text, Label, Button, Group, mountView } = ui;
    const samples = names.map(font => Text({font, as:"h1"}, font));
    const inner = Text("Play");
    const control = Button({font:"headline"}, Label({}, inner));
    const styled = Text("Inherited");
    const scoped = Group({class:"custom"}, Button({}, styled));
    const explicit = Text({font:"footnote", class:"custom"}, "Overridden");
    const screen = mountView(document.body, Group({}, ...samples, control, scoped, explicit));
    const values = [...samples, inner, styled, explicit].map(metrics);
    const family = getComputedStyle(styled).fontFamily;
    const attributes = samples.map(node => node.hasAttribute("font") ? "raw" : node.dataset.uiFont);
    screen.dispose();
    return { values, family, attributes };
  }, names);
  assert.deepEqual(result.attributes, names);
  assert.deepEqual(result.values, [
    ...names.map(name => preset(Font[name])), preset(Font.headline), [19,27,500], [19,27,500],
  ]);
  assert.match(result.family, /serif/);
});

test("late text follows nested Dynamic Type and root size changes in a shadow tree", async t => {
  const page = await fixture(t);
  const result = await page.evaluate(() => {
    const { Text, Button, Group, mountView, applyEnvironment } = ui;
    const shadow = document.body.attachShadow({mode:"open"});
    const root = Group(), local = Group();
    const screen = mountView(shadow, root);
    const body = Text("Track"), caption = Text("Length"), title = Text({as:"h2"}, "Album");
    root.append(body, Group({font:"caption"}, local));
    local.append(Button({}, caption), title);
    const read = () => [body, caption, title].map(node => metrics(node)[0]);
    applyEnvironment(root, {dynamicTypeSize:"xLarge"});
    const shared = read();
    applyEnvironment(local, {dynamicTypeSize:"small"});
    const nested = read();
    document.documentElement.style.fontSize = "20px";
    const zoomed = read();
    screen.dispose();
    return [shared, nested, zoomed];
  });
  for (const [i, sizes] of result.entries()) {
    [Font.body, Font.caption, Font.title].forEach((font, index) => {
      const { size } = fontMetrics(font, {
        dynamicTypeSize:i && index ? "small" : "xLarge", rootFontSize:i === 2 ? 20 : 16,
      });
      assert.ok(Math.abs(sizes[index] - size) < .01, `Expected ${size}px, received ${sizes[index]}px`);
    });
  }
});
