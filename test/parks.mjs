import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startParks } from "../tools/parks.mjs";

let browser, server, url;
before(async () => {
  server = await startParks(0);
  url = `http://127.0.0.1:${server.address().port}/`;
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  console.log(browser.browserType().name(), browser.version());
});
after(async () => {
  server?.close();
  await browser?.close();
});

function button(scope, name) {
  return scope.getByRole("button", { name, exact: true });
}

async function phone(t, reducedMotion = "reduce") {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion,
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await button(page, "Open Yosemite").waitFor();
  return page;
}

test("a featured bookmark survives reload and can be removed from the saved detail", async t => {
  const page = await phone(t);
  const bookmark = button(page.locator("#featured"), "Save Yosemite");
  await bookmark.tap();
  assert.equal(await bookmark.getAttribute("aria-pressed"), "true");
  await page.reload();
  assert.equal(await bookmark.getAttribute("aria-pressed"), "true");
  await button(page, "Saved").tap();
  const saved = page.locator("#saved");
  assert.deepEqual(await saved.locator("li b").allTextContents(), ["Yosemite"]);
  await saved.locator("li button").tap();
  const article = page.getByRole("article", { name: "Yosemite" });
  await button(article, "Save Yosemite").tap();
  assert.equal(await button(article, "Save Yosemite").getAttribute("aria-pressed"), "false");
  await button(article, "Back").tap();
  await saved.getByText("No saved parks").waitFor();
  await button(page, "Explore parks").tap();
  assert.equal(await bookmark.getAttribute("aria-pressed"), "false");
  await page.reload();
  assert.equal(await bookmark.getAttribute("aria-pressed"), "false");
});

test("landmark search opens the matching park, with a working system and in-app back stack", async t => {
  const page = await phone(t);
  await button(page, "Search").tap();
  const field = page.getByRole("searchbox");
  await field.fill("no such park");
  await page.getByText("No parks found").waitFor();
  await field.fill("tunnel view");
  const results = page.locator("#search li");
  assert.deepEqual(await results.locator("b").allTextContents(), ["Yosemite"]);
  await results.getByRole("button").tap();
  const park = page.getByRole("article", { name: "Yosemite" });
  await button(park, "Tunnel View").tap();
  const place = page.getByRole("article", { name: "Tunnel View" });
  await place.waitFor();
  assert.equal(page.url(), url + "#/yosemite/0");
  await page.goBack();
  await park.waitFor();
  assert.equal(page.url(), url + "#/yosemite");
  await page.goForward();
  await place.waitFor();
  await button(place, "Back").tap();
  await button(park, "Back").tap();
  await field.waitFor();
  assert.equal(page.url(), url);
  assert.equal(await field.inputValue(), "tunnel view");
  assert.equal(await results.count(), 1);
});

test("reloading a place preserves its parent routes without duplicating browser history", async t => {
  const page = await phone(t);
  await button(page, "Open Yosemite").tap();
  await button(page, "Tunnel View").tap();
  const place = page.getByRole("article", { name: "Tunnel View" });
  await place.waitFor();
  const length = await page.evaluate(() => history.length);
  await page.reload();
  await place.waitFor();
  assert.equal(await page.evaluate(() => history.length), length);
  await page.goBack();
  await page.getByRole("article", { name: "Yosemite" }).waitFor();
  await page.goBack();
  await button(page, "Open Yosemite").waitFor();
  assert.equal(page.url(), url);
});

test("the sheet changes appearance, density and park order across reloads", async t => {
  const page = await phone(t);
  const first = page.locator("#explore li button").first();
  const initialHeight = (await first.boundingBox()).height;
  const body = page.locator("body");
  const states = page.locator("#explore li small");
  const byState = (await states.allTextContents()).sort();
  assert.notDeepEqual(await states.allTextContents(), byState);
  await button(page, "Settings").tap();
  const dialog = page.getByRole("dialog");
  const glass = dialog.getByRole("switch", { name: "Liquid Glass" });
  const compact = dialog.getByRole("switch", { name: "Compact rows" });
  assert.equal(await glass.getAttribute("aria-checked"), "true");
  await glass.tap();
  await compact.tap();
  assert.equal(await compact.getAttribute("aria-checked"), "true");
  await button(dialog, "Done").tap();
  await dialog.waitFor({ state: "hidden" });
  assert.ok((await first.boundingBox()).height < initialHeight);
  assert.equal(await body.getAttribute("data-ui-theme"), "classic");
  await button(page, "Sort parks").tap();
  await button(dialog, "State").tap();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await states.allTextContents(), byState);
  await page.reload();
  await first.waitFor();
  assert.equal(await body.getAttribute("data-ui-theme"), "classic");
  assert.ok((await first.boundingBox()).height < initialHeight);
  assert.deepEqual(await states.allTextContents(), byState);
});

test("dragging a live sheet down dismisses it and restores access to the featured park", async t => {
  const page = await phone(t, "no-preference");
  await button(page, "Settings").click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const panel = dialog.locator(".panel");
  await page.waitForFunction(() => !document.querySelector(".panel").getAnimations().length);
  const grip = await dialog.locator(".handle").boundingBox();
  const initial = await panel.boundingBox();
  const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + initial.height * 0.65, { steps: 6 });
  assert.ok((await panel.boundingBox()).y > initial.y + initial.height / 2);
  await page.mouse.up();
  await dialog.waitFor({ state: "hidden" });
  await button(page, "Open Yosemite").click();
  await page.getByRole("article", { name: "Yosemite" }).waitFor();
  await page.waitForFunction(() => !document.querySelector(".detail").getAnimations().length);
  await button(page, "Back").click();
  await page.locator(".detail").waitFor({ state: "detached" });
  assert.equal(page.url(), url);
});

test("rapid tab changes settle on one accessible page and preserve the search", async t => {
  const page = await phone(t, "no-preference");
  const state = await page.evaluate(async () => {
    const press = name => document.querySelector('[data-tab="' + name + '"]').click();
    const input = document.querySelector("#search input");
    press("search");
    input.value = "Maine";
    input.dispatchEvent(new Event("input"));
    press("saved");
    press("explore");
    press("search");
    await Promise.allSettled(document.getAnimations().map(effect => effect.finished));
    await new Promise(resolve => requestAnimationFrame(resolve));
    return {
      shown: [...document.querySelectorAll(".tab:not([hidden])")].map(p => p.id),
      active: document.querySelector("nav [aria-current]").dataset.tab,
      focused: document.activeElement === input,
      savedText: input.value,
      results: [...document.querySelectorAll("#search .row b")].map(b => b.textContent),
    };
  });
  assert.deepEqual(state, {
    shown: ["search"], active: "search", focused: true, savedText: "Maine", results: ["Acadia"],
  });
});

test("all park and landmark images load and the source buttons keep their history", async t => {
  const page = await phone(t);
  const images = await page.evaluate(async () => {
    const parks = await (await fetch("/parks.json")).json();
    const photos = parks.flatMap(p => [p.id, ...p.places.map((_, i) => p.id + "-" + i)]);
    return Promise.all(photos.map(async name => {
      const image = new Image();
      image.src = "/photos/" + name + ".jpg";
      await image.decode();
      return image.naturalWidth;
    }));
  });
  assert.equal(images.length, 32);
  assert.ok(images.every(width => width >= 800));
  await button(page, "Show Zion").tap();
  await page.waitForFunction(() => document.querySelector("#dots [aria-current]")?.ariaLabel === "Show Zion");
  await button(page, "Open Zion").tap();
  await button(page, "The Narrows").tap();
  assert.equal(await page.locator(".place .cover img").getAttribute("src"), "/photos/zion-0.jpg");
  await page.goBack();
  await page.goBack();
  await button(page, "Open Zion").waitFor();
  assert.equal(await button(page, "Show Zion").getAttribute("aria-current"), "true");
});
