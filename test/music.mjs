import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { chromium, webkit } from "playwright";
import { lyrics } from "../examples/music/lyrics.js";
import { startMusic } from "../tools/music.mjs";

const isWebKit = process.env.BROWSER === "webkit";
let browser, server, url;

before(async () => {
  server = await startMusic(0);
  url = "http://127.0.0.1:" + server.address().port + "/";
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = isWebKit ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
});

after(async () => {
  server?.close();
  await browser?.close();
});

const phone = { width: 390, height: 844, hasTouch: true, isMobile: true };

async function open(t, { width = 1440, height = 900, ...options } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce", ...options });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.locator("#rail button").first().waitFor();
  // Mute the test element only. Use the real decoder, audio clock and seeking.
  await page.locator("#audio").evaluate(audio => { audio.muted = true; });
  return page;
}

async function waitTrack(page, id, paused) {
  await page.waitForFunction(({ id, paused }) => {
    const audio = document.getElementById("audio");
    return audio.currentSrc.endsWith("/assets/" + id + ".mp3") && audio.paused === paused &&
      audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !audio.seeking;
  }, { id, paused });
}

async function waitCover(page) {
  await page.waitForFunction(() => {
    const cover = document.getElementById("cover");
    return document.getElementById("player").open && cover.offsetWidth > 100 &&
      Math.abs(cover.getBoundingClientRect().width - cover.offsetWidth) < 1;
  });
  return page.locator("#cover").boundingBox();
}

async function closeCheck(page) {
  await page.locator("#player").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#player").evaluate(dialog => dialog.open), false);
  assert.equal(await page.locator("#dock").isVisible(), true);
}

async function checkAccessible(page, selectors) {
  assert.deepEqual(await page.evaluate(selectors => selectors.filter(selector => {
    const element = document.querySelector(selector);
    if (!element) return true;
    const { width, height, left, right, top, bottom } = element.getBoundingClientRect();
    if (!width || !height || left < -1 || top < -1 || right > innerWidth + 1 || bottom > innerHeight + 1) return true;
    return !element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }), selectors), [], "controls are inside the viewport and their centers are tappable");
}

test("mini and full controls operate one audio clock, including slider and lyric seeks", async t => {
  const page = await open(t);
  await page.click("#featuredPlay");
  await waitTrack(page, 0, false);
  await page.waitForFunction(() => document.getElementById("audio").currentTime > 0.15);
  await page.click("#miniOpen");
  await waitCover(page);
  await page.click("#full-play");
  await waitTrack(page, 0, true);
  const seek = page.locator("#full-seek");
  const box = await seek.boundingBox();
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height / 2);
  await page.waitForFunction(() => {
    const audio = document.getElementById("audio");
    return !audio.seeking && Math.abs(audio.currentTime / audio.duration - 0.55) < 0.04;
  });
  await seek.press("Home");
  await page.waitForFunction(() => document.getElementById("audio").currentTime < 0.2);
  await page.click("#showLyrics");
  const lines = page.locator("#lines button");
  await lines.first().waitFor();
  assert.equal(await lines.count(), lyrics.length);
  const [time, text] = lyrics[4];
  const line = lines.filter({ hasText: text });
  await line.click();
  await page.waitForFunction(time => {
    const audio = document.getElementById("audio");
    return !audio.seeking && Math.abs(audio.currentTime - time) < 1;
  }, time);
  await page.click("#collapse");
  await closeCheck(page);
  assert.ok(await page.locator("#audio").evaluate((audio, time) => audio.currentTime >= time - 0.1, time));
});

test("keyboard opening and Escape restore focus and respect reduced motion", async t => {
  const page = await open(t, { width: 1024, height: 768 });
  await page.locator("#miniOpen").press("Enter");
  await waitCover(page);
  assert.ok(await page.locator("#player").evaluate(dialog => dialog.contains(document.activeElement)));
  await page.keyboard.press("Escape");
  await closeCheck(page);
  assert.equal(await page.evaluate(() => document.activeElement.id), "miniOpen");
  await page.locator("#mini-next").press("Enter");
  await waitTrack(page, 1, true);
  await page.locator("#mini-play").press("Space");
  await waitTrack(page, 1, false);
  await page.locator("#mini-play").press("Space");
  await waitTrack(page, 1, true);
});

test("mouse drags lock to their axis, reverse the artwork motion and dismiss", async t => {
  const page = await open(t, { reducedMotion: "no-preference" });
  await page.click("#miniOpen");
  const initial = await waitCover(page);
  const x = initial.x + initial.width / 2, y = initial.y + initial.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - initial.width * 0.45, y + 10, { steps: 8 });
  await page.mouse.up();
  await waitTrack(page, 1, true);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 7, y + 150, { steps: 6 });
  const partial = await page.locator("#cover").boundingBox();
  assert.ok(partial.width < initial.width - 10 && partial.y > initial.y, "cover follows the pointer before release");
  await page.mouse.move(x, y, { steps: 6 });
  await page.mouse.up();
  const restored = await waitCover(page);
  assert.ok(Math.abs(restored.x - initial.x) < 2 && Math.abs(restored.y - initial.y) < 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, page.viewportSize().height - 10, { steps: 8 });
  await page.mouse.up();
  await closeCheck(page);
  await waitTrack(page, 1, true);
});

test("phone taps remain usable after rotation and while advancing tracks", async t => {
  const page = await open(t, phone);
  await checkAccessible(page, ["#miniOpen", "#mini-play", "#mini-next"]);
  await page.tap("#miniOpen");
  await waitCover(page);
  const controls = ["#collapse", "#full-play", "#full-next", "#full-seek", "#showQueue", "#showLyrics"];
  await checkAccessible(page, controls);
  await page.setViewportSize({ width: phone.height, height: phone.width });
  await waitCover(page);
  await checkAccessible(page, controls);
  await page.tap("#full-next");
  await waitTrack(page, 1, true);
  await page.tap("#collapse");
  await closeCheck(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("a cancelled touch drag springs back before another touch dismisses the player", { skip: isWebKit }, async t => {
  const page = await open(t, { ...phone, reducedMotion: "no-preference" });
  await page.tap("#miniOpen");
  const initial = await waitCover(page);
  const session = await page.context().newCDPSession(page);
  const x = initial.x + initial.width / 2, y = initial.y + initial.height / 2;
  const touch = (type, dy) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: dy == null ? [] : [{ x, y: y + dy, id: 1 }],
  });
  await touch("touchStart", 0);
  await touch("touchMove", 60);
  await touch("touchMove", 140);
  const partial = await page.locator("#cover").boundingBox();
  assert.ok(partial.y > initial.y + 16);
  await touch("touchCancel");
  await waitCover(page);
  await touch("touchStart", 0);
  for (const dy of [60, 140, 240, 320, 400]) await touch("touchMove", dy);
  await touch("touchEnd");
  await closeCheck(page);
  await page.click("#mini-next");
  await waitTrack(page, 1, true);
});

test("the desktop queue reserves a column beside the library and floating dock", async t => {
  const page = await open(t);
  const trigger = page.locator("#dock [data-queue]");
  await trigger.press("Enter");
  await page.locator("#queue[open]").waitFor();
  const sidebar = await page.locator("#sidebar").boundingBox();
  const queue = await page.locator("#queue").boundingBox();
  assert.ok(Math.abs(queue.x + queue.width - page.viewportSize().width) < 1);
  for (const selector of ["#feature", "#rail", "#dock"]) {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box.x >= sidebar.x + sidebar.width && box.x + box.width <= queue.x,
      selector + " fits between sidebar and queue");
  }
  await checkAccessible(page, ["#search", "#featuredPlay", "#miniOpen", "#mini-play", "#closeQueue"]);
  await page.keyboard.press("Escape");
  await page.locator("#queue").waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(button => document.activeElement === button));
});

test("Now Playing splits with the queue and Escape closes only the inspector", async t => {
  const page = await open(t);
  await page.locator("#miniOpen").press("Enter");
  await waitCover(page);
  await page.locator("#showQueue").press("Enter");
  await page.locator("#queue[open]").waitFor();
  const stage = await page.locator("#player .stage").boundingBox();
  const queue = await page.locator("#player #queue").boundingBox();
  const half = page.viewportSize().width / 2;
  assert.ok(stage.x >= 0 && stage.x + stage.width <= half + 1);
  assert.ok(Math.abs(queue.x - half) < 1 && Math.abs(queue.width - half) < 1);
  await checkAccessible(page, ["#full-play", "#full-next", "#showQueue", "#closeQueue"]);
  const order = () => page.locator("#upcoming [data-song]").evaluateAll(nodes => nodes.map(n => n.dataset.song));
  const first = await order();
  await page.locator('#upcoming [data-move="1"]').first().click();
  assert.deepEqual(await order(), [first[1], first[0], ...first.slice(2)]);
  await page.keyboard.press("Escape");
  await page.locator("#queue").waitFor({ state: "hidden" });
  assert.ok(await page.locator("#player[open]").isVisible());
  assert.equal(await page.evaluate(() => document.activeElement.id), "showQueue");
  await page.click("#full-next");
  await waitTrack(page, 2, true);
  await page.keyboard.press("Escape");
  await closeCheck(page);
});

test("compact Up Next takes focus and Escape returns to Now Playing", async t => {
  const page = await open(t, phone);
  await page.tap("#miniOpen");
  await waitCover(page);
  await page.tap("#showQueue");
  const queue = page.locator("#queue:modal");
  await queue.waitFor();
  assert.equal((await queue.boundingBox()).width, phone.width);
  assert.equal(await page.evaluate(() => document.activeElement.id), "closeQueue");
  await page.keyboard.press("Escape");
  await page.locator("#queue").waitFor({ state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "showQueue");
  await checkAccessible(page, ["#full-play", "#showQueue"]);
});

test("imported tracks pair with local LRC lyrics and keep file text literal", async t => {
  const page = await open(t);
  const buffer = await readFile(new URL("../examples/music/assets/1.mp3", import.meta.url));
  const title = "Glass <br> Echo";
  const base = "Local artist - " + title;
  await page.setInputFiles("#files", [
    { name: base + ".mp3", mimeType: "audio/mpeg", buffer },
    { name: base + ".lrc", mimeType: "text/plain", buffer: Buffer.from("[00:02.20]Lyrics <em>here</em>") },
  ]);
  const imported = page.locator("#results").getByText(title, { exact: true });
  await imported.click();
  await page.waitForFunction(() => {
    const audio = document.getElementById("audio");
    return audio.currentSrc.startsWith("blob:") && !audio.paused && audio.currentTime > 0;
  });
  await page.click("#miniOpen");
  await waitCover(page);
  await page.click("#showLyrics");
  await page.locator("#lines").getByText("Lyrics <em>here</em>", { exact: true }).waitFor();
  assert.equal(await page.locator("#lines em, #player [data-title] br").count(), 0);
});

test("favorites survive a reload and desktop search selects a matching track", async t => {
  const page = await open(t);
  const favorite = page.locator("#heroHeart");
  await favorite.click();
  assert.equal(await favorite.getAttribute("aria-pressed"), "true");
  await page.reload();
  await page.locator("#heroHeart[aria-pressed=true]").waitFor();
  await page.locator("#audio").evaluate(audio => { audio.muted = true; });
  const search = page.locator("#search");
  await search.fill("Third Rail");
  const results = page.locator("#results");
  await results.getByText("Third Rail", { exact: true }).click();
  await waitTrack(page, 3, false);
  await page.locator("#miniOpen [data-title]").filter({ hasText: "Third Rail" }).waitFor();
});

test("a grabbed release row scrolls without playing and one trackpad stroke skips once", async t => {
  const page = await open(t, { width: 1130, height: 750 });
  const rail = page.locator("#rail");
  const release = await rail.locator("button").nth(2).boundingBox();
  const x = release.x + release.width / 2, y = release.y + 38;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x - 210, y, {steps:8});
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("#rail").scrollLeft > 50);
  assert.ok(await page.locator("#audio").evaluate(audio => audio.paused && audio.src.endsWith("/0.mp3")));
  await page.click("#miniOpen");
  const box = await waitCover(page);
  await page.mouse.move(box.x + box.width/2,box.y + box.height/2);
  await page.mouse.wheel(120,0);
  await page.mouse.wheel(80,0);
  await page.mouse.wheel(40,0);
  await waitTrack(page,1,true);
  assert.equal(await page.locator("#faces .art").nth(1).evaluate(el=>el.classList.contains("record")),true);
});

test("queue moves retain keyboard focus and change the next track", async t => {
  const page = await open(t);
  await page.click("#miniOpen");
  await page.click("#showQueue");
  await page.locator("#upcoming [data-move='1']").first().press("Enter");
  assert.equal(await page.locator("#upcoming .song").first().getAttribute("data-track"),"2");
  assert.equal(await page.evaluate(() => document.activeElement.closest(".song")?.dataset.track),"1");
  await page.click("#closeQueue");
  await page.click("#full-next");
  await waitTrack(page,2,true);
});

test("phone library opens a playlist and keeps the displayed song order",async t => {
  const page = await open(t, phone);
  await page.tap("#mobileNav [data-nav=library]");
  await page.tap("#libraryNav [data-nav=late]");
  await page.tap("#results [data-song='3']");
  await waitTrack(page,3,false);
  await page.tap("#mini-next");
  await waitTrack(page,1,false);
  await page.tap("#back");
  await page.tap("footer [data-nav=search]");
  await page.fill("#search","Velvet");
  assert.equal(await page.locator("#results .song").count(),1);
});

test("the desktop dock overlays artwork and release titles scroll clear of it", async t => {
  const page = await open(t);
  for (const [width,height] of [[320,568],[375,667],[390,844],[1024,768],[1280,800],[1440,900]]) {
    await page.setViewportSize({width,height});
    await page.locator("#scroller").evaluate(node => { node.scrollTop = 0; });
    const first = page.locator("#rail strong").first();
    const dock = await page.locator("#dock").boundingBox();
    if (width > 760) {
      const cover = await page.locator("#rail .art").first().boundingBox();
      assert.ok(cover.y < dock.y + dock.height && cover.y + cover.height > dock.y,
        "dock overlaps release artwork at " + width + " × " + height);
      await first.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    }
    const title = await first.boundingBox();
    const header = await page.locator("header").boundingBox();
    assert.ok(title.y >= header.y + header.height && title.y + title.height < dock.y,
      "first title clear of header and dock at " + width + " × " + height);
  }
});

test("changing from compact to regular width keeps the current scroll position", async t => {
  const page = await open(t, { width:390, height:700 });
  await page.locator("#scroller").evaluate(node => { node.scrollTop = 180; });
  await page.setViewportSize({width:1024, height:700});
  await page.locator("#sidebar #search").waitFor();
  assert.ok(await page.locator("#scroller").evaluate(node => node.scrollTop > 0));
});

test("the desktop player starts its timeline under the cover and reveals volume on demand", async t => {
  const page = await open(t, {width:946,height:566});
  const thumb = await page.locator("#thumb").boundingBox();
  const seek = await page.locator("#mini-seek").boundingBox();
  assert.ok(Math.abs(thumb.x - seek.x) < 1 && seek.y + seek.height / 2 > thumb.y + thumb.height);
  const volume = page.locator("#miniVolume input");
  await page.mouse.move(0,0);
  await page.locator("#mini-mute").hover();
  assert.ok((await volume.boundingBox()).width > 60);
  await page.mouse.move(0,0);
  await page.locator("#mini-mute").focus();
  // WebKit on macOS uses Option-Tab to include non-text controls.
  await page.keyboard.press(isWebKit && process.platform === "darwin" ? "Alt+Tab" : "Tab");
  assert.equal(await volume.evaluate(control => control === document.activeElement),true);
  assert.ok((await volume.boundingBox()).width > 60);
  await volume.press("Home");
  assert.equal(await volume.inputValue(),"0");
  await volume.press("ArrowRight");
  assert.ok(Number(await volume.inputValue()) > 0);
});

test("the desktop title stays beside transport when the song or column width changes", async t => {
  const page = await open(t);
  const layout = () => page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const dock=box("#dock"), transport=box("#miniControls .transport"), thumb=box("#thumb");
    const title=box("#miniOpen strong"), text=box("#miniOpen .trackText"), extras=box("#dock .extras");
    return { offset:title.left-dock.left, width:dock.width, gap:thumb.left-transport.right,
      left:title.left, thumb:thumb.right, textRight:text.right, extras:extras.left };
  });
  const before = await layout();
  assert.ok(before.width <= 701 && before.offset < before.width * .36,JSON.stringify(before));
  await page.click("#mini-previous");
  await page.locator("#miniOpen [data-title]").filter({hasText:"All the Satellites"}).waitFor();
  const after = await layout();
  assert.ok(Math.abs(before.left - after.left)<1 && Math.abs(before.width - after.width)<1);
  await page.click("#dock [data-queue]");
  await page.setViewportSize({width:900,height:742});
  await page.waitForFunction(()=>document.querySelector("#sidebar").clientWidth < 100);
  for (const sample of [before,after,await layout()]) {
    assert.ok(sample.gap>0 && sample.gap<=22 && sample.left>sample.thumb && sample.textRight<=sample.extras,JSON.stringify(sample));
  }
});

test("New, Radio, Recently Added and the separate search button are functional", async t => {
  const page = await open(t, {...phone,colorScheme:"light"});
  const tap = key => page.tap("footer [data-nav="+key+"]");
  await tap("new");
  await page.tap("#newGrid [data-song='1']");
  await waitTrack(page,1,false);
  await tap("radio");
  await page.locator("#stations button").first().tap();
  await waitTrack(page,6,false);
  await page.tap("#mini-next");
  await waitTrack(page,4,false);
  await tap("library");
  await page.locator("#recentGrid .release").first().tap();
  await waitTrack(page,7,false);
  await tap("search");
  await page.locator("#search").waitFor();
  assert.ok(await page.locator("#search").evaluate(field=>field===document.activeElement));
});
