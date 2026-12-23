// Capture only Vista, in two isolated Chrome contexts with separate favorites.
// CDP timestamps preserve both input timing and pauses between composited frames.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as hold } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startVista } from "./vista.mjs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const credits = readFileSync(new URL("../examples/parks/PHOTOS.md", import.meta.url), "utf8");
const output = new URL("../artifacts/", import.meta.url);
mkdirSync(output, { recursive: true });

async function capture(url, touch) {
  const width = touch ? 390 : 1440, height = touch ? 844 : 900;
  const scale = touch ? 2 : 1;
  const browser = await chromium.launch({
    ...(existsSync(chrome) ? { channel: "chrome" } : {}),
    args: ["--force-device-scale-factor=" + scale],
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: scale,
      hasTouch: touch, isMobile: touch, reducedMotion: "no-preference", colorScheme: "light",
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.goto(url);
    await page.waitForSelector("#film [aria-current=true]");
    await page.evaluate(() => Promise.all(Array.from(document.images, img => { img.loading = "eager"; return img.decode(); })));
    const client = await page.context().newCDPSession(page);
    const frames = [];
    client.on("Page.screencastFrame", ({data, metadata, sessionId}) => {
      void client.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      frames.push({ time: metadata.timestamp, jpeg: Buffer.from(data, "base64") });
    });

    // Exercise the actual input handlers. Each drag follows wall time, not
    // a fixed number of automation calls that changes speed between machines.
    async function pointer(type, x, y) {
      if (touch) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touch" + type, touchPoints: type === "End" ? [] : [{x, y, id: 1, force: .5}],
        });
      } else if (type === "End") {
        await page.mouse.up();
      } else {
        await page.mouse.move(x, y);
        if (type === "Start") await page.mouse.down();
      }
    }
    async function press(selector) {
      const button = page.locator(selector);
      await button.waitFor();
      const bounds = await button.boundingBox();
      await pointer("Start", bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await hold(96);
      await pointer("End");
    }
    async function drag(x, y, dx, dy, duration, reverse = false) {
      await pointer("Start", x, y);
      await hold(50);
      const start = performance.now();
      for (;;) {
        const t = Math.min(1, (performance.now() - start) / duration);
        const p = reverse ? Math.sin(t * Math.PI * .91) : t * t * (3 - 2 * t);
        await pointer("Move", x + dx * p, y + dy * p);
        if (t === 1) break;
        await hold(6);
      }
      await pointer("End");
    }
    await client.send("Page.startScreencast", {
      format: "jpeg", quality: 94, everyNthFrame: 1,
      maxWidth: width * scale, maxHeight: height * scale,
    });
    await hold(900);
    await drag(width * .77, height * .47, -width * .43, 6, 940, true);
    await hold(570);
    assert.equal(await page.textContent("#title"), "Tunnel View");
    await drag(width * .84, height * .51, -width * .72, -9, 950);
    await hold(1130);
    assert.equal(await page.textContent("#title"), "Schwabacher Landing");
    await press("#favorite");
    await hold(810);
    assert.equal(await page.getAttribute("#favorite", "aria-pressed"), "true");
    await press("#next");
    await hold(1320);
    assert.equal(await page.textContent("#title"), "Olympic");
    await press("#info");
    await hold(1810);
    const handle = await page.locator("#details .handle").boundingBox();
    const y = handle.y + handle.height / 2;
    await drag(width / 2, y, 2, (height - y) * .75, 500);
    await page.locator("#details").waitFor({ state: "hidden" });
    await hold(620);
    await press("#search");
    await hold(880);
    await page.keyboard.type("Lake", { delay: 110 });
    await hold(730);
    await press('#results button:has-text("Lake McDonald")');
    await page.locator("#collection").waitFor({ state: "hidden" });
    await hold(960);
    assert.equal(await page.textContent("#title"), "Lake McDonald");
    await press("#focus");
    await hold(1330);
    await press("#focus");
    await hold(760);
    // Move from a bright, textured backdrop to a saturated sky. Pull the
    // adjoining photo under the toolbar and let it settle back on Zion.
    await press("#search");
    await hold(810);
    await page.keyboard.type("Zion", { delay: 110 });
    await hold(650);
    await press('#results button:has-text("Court of the Patriarchs")');
    await page.locator("#collection").waitFor({ state: "hidden" });
    await hold(960);
    await drag(width * .82, height * .48, -width * .56, 0, 1350, true);
    await hold(940);
    assert.equal(await page.textContent("#title"), "Court of the Patriarchs");
    assert.equal(await page.getAttribute("nav", "data-ink"), "white");
    await press("#search");
    await hold(800);
    await page.keyboard.type("Hurr", { delay: 100 });
    await hold(530);
    await press('#results button:has-text("Hurricane Ridge")');
    await page.locator("#collection").waitFor({ state: "hidden" });
    await hold(1200);
    assert.equal(await page.textContent("#title"), "Hurricane Ridge");
    assert.equal(await page.getAttribute("nav", "data-ink"), "white");
    await client.send("Page.stopScreencast");
    assert.deepEqual(errors, []);
    assert.ok(frames.length >= 100, "Too few frames received from Chrome");
    return frames;
  } finally {
    await browser.close();
  }
}

async function encode(frames, touch) {
  const file = fileURLToPath(new URL(touch ? "vista-touch.mp4" : "vista.mp4", output));
  const ffmpeg = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-framerate", "60", "-f", "image2pipe",
    "-vcodec", "mjpeg", "-i", "-", "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
    "-metadata", "title=Vista • " + (touch ? "Touch" : "Mouse") + " walkthrough",
    "-metadata", "comment=" + credits,
    "-movflags", "+faststart", file,
  ], { stdio: ["pipe", "ignore", "inherit"] });
  const status = once(ffmpeg, "close");
  let count = 0;
  for (let i = 0; i < frames.length; i++) {
    const end = frames[i + 1]?.time ?? frames[i].time + .65;
    const until = Math.round((end - frames[0].time) * 60);
    while (count < until) {
      if (!ffmpeg.stdin.write(frames[i].jpeg)) await once(ffmpeg.stdin, "drain");
      count++;
    }
  }
  ffmpeg.stdin.end();
  assert.equal((await status)[0], 0, "ffmpeg failed");
  console.log(frames.length + " rendered frames in " + (count / 60).toFixed(2) + "s. " + file);
}

const server = await startVista(0);
try {
  const url = "http://127.0.0.1:" + server.address().port + "/";
  for (const touch of [false, true]) await encode(await capture(url, touch), touch);
} finally {
  server.close();
}
