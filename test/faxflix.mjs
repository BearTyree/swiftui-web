import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

test("Faxflix waits for layout, reaches the credits and previews artwork offline", async t => {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = process.env.BROWSER === "firefox" ? await firefox.launch()
    : process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? {channel:"chrome"} : {});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1366,height:768}, reducedMotion:"reduce"});
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const base = "https://fixture.test/faxflix/";
  const root = new URL("../build/pages/faxflix/", import.meta.url);
  await page.route("**/*", async route => {
    const request = route.request();
    const url = request.url();
    if (!url.startsWith(base) || ["fetch", "xhr", "media"].includes(request.resourceType())) {
      errors.push("Unexpected request " + url);
      return route.abort();
    }
    const file = url.slice(base.length) || "index.html";
    // A cached script can execute before WebKit resolves the CSS scroll insets.
    if (file === "style.css") await delay(350);
    return route.fulfill({path:fileURLToPath(new URL(file, root))});
  });
  await page.goto(base);
  assert.deepEqual(errors, []);
  await page.waitForSelector("#title[aria-label] img");
  assert.match(await page.locator("#title img").getAttribute("src"), /-logo[.]png$/);
  assert.match(await page.locator("#backdrop img").first().getAttribute("src"), /[.]jpg$/);
  for (const row of ["continue", "short"]) {
    const cards = page.locator(`[data-track="${row}"] .card`);
    const images = await cards.evaluateAll(nodes => nodes.map(node => ({
      id:node.dataset.id, src:node.querySelector(".face img").getAttribute("src"),
    })));
    assert.ok(images.length, row);
    for (const {id,src} of images) assert.ok(src.endsWith("/" + id + "-wide.jpg"), src);
  }
  const count = await page.locator('[data-track="movies"] .card, [data-track="tv"] .card').count();
  await page.click("#play");
  await page.waitForSelector("#player[open] .stills img.current");
  assert.equal(await page.locator("audio, video").count(), 0);
  await page.keyboard.press("Escape");
  await page.waitForSelector("#player[open]", {state:"hidden"});
  await page.keyboard.press("End");
  const link = page.locator("footer.notice a");
  await page.waitForFunction(() => {
    const rect = document.querySelector("footer.notice").getBoundingClientRect();
    return rect.top > 0 && rect.bottom <= innerHeight;
  });
  assert.match(await page.locator("footer.notice").innerText(), /doesn’t play movies or TV episodes/);
  await page.goto(await link.evaluate(a => a.href));
  assert.equal(await page.locator("section a[href^='https://www.themoviedb.org/']").count(), count);
  assert.equal(await page.locator("details a").filter({hasText:"Widescreen poster"}).count(), count);
  assert.equal(await page.locator("aside img").getAttribute("src"), "./tmdb.svg");
  await page.locator("summary").first().click();
  assert.ok(await page.locator("details[open] a[href^='https://image.tmdb.org/']").count() >= 3);
  assert.deepEqual(errors, []);
});
