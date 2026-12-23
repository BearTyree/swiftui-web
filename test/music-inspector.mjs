import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { startMusic } from "../tools/music.mjs";

let browser, server;
before(async () => {
  server = await startMusic(0);
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel:"chrome" } : {});
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function queuedPlayer(t) {
  // Skip entrance animations during setup. Explicitly enable them for the
  // measured sequence, even when the host machine prefers reduced motion.
  const page = await browser.newPage({ viewport:{width:1280,height:800}, reducedMotion:"reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(6000);
  await page.goto("http://127.0.0.1:" + server.address().port);
  await page.locator("#audio").evaluate(audio => { audio.muted = true; });
  await page.click("#miniOpen");
  await page.click("#showQueue");
  await page.locator("#player #queue[open]").waitFor();
  await page.emulateMedia({ reducedMotion:"no-preference" });
  await page.waitForFunction(() => matchMedia("(prefers-reduced-motion:no-preference)").matches &&
    getComputedStyle(document.querySelector("#queue")).opacity === "1");
  return page;
}

for (const reverse of [false,true]) {
  test(reverse ? "reopening Up Next mid-fade cancels the old dismissal"
    : "Up Next fades out without dismissing Now Playing", async t => {
    const page = await queuedPlayer(t);
    const mid = await page.evaluate(reverse => {
      const queue = document.querySelector("#queue");
      document.querySelector("#closeQueue").click();
      // Seek to a real intermediate CSS frame. Slow CI hosts can miss a
      // short fade entirely if sampled by a timer or a second driver call.
      const fade = queue.getAnimations().find(a => a.transitionProperty === "opacity");
      if (fade) fade.currentTime = fade.effect.getComputedTiming().duration / 2;
      const sample = { open:queue.open, opacity:Number(getComputedStyle(queue).opacity) };
      if (reverse) document.querySelector("#showQueue").click();
      return sample;
    }, reverse);
    assert.ok(mid.open && mid.opacity > 0 && mid.opacity < 1, "live queue during fade " + JSON.stringify(mid));
    await page.waitForFunction(reverse => {
      const queue = document.querySelector("#queue");
      return !queue.getAnimations().length && !document.querySelector("#player").getAnimations().length &&
        queue.open === reverse && (!reverse || getComputedStyle(queue).opacity === "1");
    }, reverse);
    assert.ok(await page.locator("#player:modal").isVisible());
    assert.equal(await page.locator("#showQueue").getAttribute("aria-expanded"), String(reverse));
    assert.equal(await page.evaluate(() => document.activeElement.id), reverse ? "closeQueue" : "showQueue");
  });
}

test("minimizing and reopening Now Playing hands off Up Next without a flash or second slide", async t => {
  const page = await queuedPlayer(t);
  for (const opening of [false,true]) {
    const frames = await page.evaluate(async opening => {
      const player = document.querySelector("#player"), queue = document.querySelector("#queue");
      const panel = document.querySelector("#panel"), backdrop = document.querySelector("#ambience");
      const cover = document.querySelector("#cover");
      const samples = [];
      document.querySelector(opening ? "#miniOpen" : "#collapse").click();
      let stable = 0;
      while (stable < 2) {
        await new Promise(requestAnimationFrame);
        const rect = queue.getBoundingClientRect();
        samples.push({
          nested:player.contains(queue), backdrop:Number(getComputedStyle(backdrop).opacity),
          alpha:Number(getComputedStyle(queue).opacity) * Number(getComputedStyle(panel).opacity),
          right:rect.right, width:rect.width,
        });
        const settled = player.open === opening && (!opening || getComputedStyle(cover).transform === "none") &&
          !queue.getAnimations().length;
        stable = settled ? stable + 1 : 0;
        if (samples.length > 600) throw Error("Player did not settle");
      }
      return samples;
    }, opening);
    // A stale nested panel used to float over Home for roughly 600 ms.
    // Reparenting then restarted its entrance from outside the viewport.
    const stale = frames.find(f => f.nested && f.backdrop < .5 && f.alpha > .05);
    assert.equal(stale, undefined, "queue over exposed Home " + JSON.stringify(stale));
    const displaced = frames.find(f => !f.width || Math.abs(f.right - 1280) > 1);
    assert.equal(displaced, undefined, "queue slid again " + JSON.stringify(displaced));
    assert.equal(frames.at(-1).nested, opening);
    assert.equal(frames.at(-1).alpha, 1);
    assert.ok(await page.locator("#queue[open] #upcoming .song").first().isVisible());
  }
});
