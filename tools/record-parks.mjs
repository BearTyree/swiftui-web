// Capture just the isolated example tab. Frame timestamps come from Chrome,
// including pauses when the compositor has nothing new to draw.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { setTimeout as hold } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startParks } from "./parks.mjs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const output = fileURLToPath(new URL("../artifacts/parks.mp4", import.meta.url));
mkdirSync(new URL("../artifacts/", import.meta.url), { recursive: true });
const browser = await chromium.launch({
  ...(existsSync(chrome) ? { channel: "chrome" } : {}),
  args: ["--force-device-scale-factor=2"],
});
const server = await startParks(0);
const frames = [];
try {
  const page = await browser.newPage({
    viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true,
    isMobile: true, colorScheme: "light", reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", error => { throw error; });
  await page.goto("http://127.0.0.1:" + server.address().port + "/");
  await page.waitForSelector(".feature");
  await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
  const client = await page.context().newCDPSession(page);
  client.on("Page.screencastFrame", ({data, metadata, sessionId}) => {
    void client.send("Page.screencastFrameAck", {sessionId}).catch(() => {});
    frames.push({ time: metadata.timestamp, jpeg: Buffer.from(data, "base64") });
  });
  await client.send("Page.startScreencast", {
    format: "jpeg", quality: 94, everyNthFrame: 1, maxWidth: 780, maxHeight: 1688,
  });
  async function touch(kind, x, y) {
    await client.send("Input.dispatchTouchEvent", {
      type: kind, touchPoints: kind === "touchEnd" ? [] : [{ x, y, id: 1, force: 0.5 }],
    });
  }
  async function tap(selector) {
    const loc = page.locator(selector);
    const {x, y, width, height} = await loc.boundingBox();
    await touch("touchStart", x + width / 2, y + height / 2);
    await hold(85);
    await touch("touchEnd");
  }
  async function drag(x, y, dx, dy, reverse = false) {
    await touch("touchStart", x, y);
    const start = Date.now(), ms = reverse ? 650 : 420;
    for (;;) {
      const p = Math.min(1, (Date.now() - start) / ms);
      const t = reverse ? Math.sin(p * Math.PI * 0.89) : p * p * (3 - 2 * p);
      await touch("touchMove", x + t * dx, y + t * dy);
      if (p === 1) break;
      await hold(6);
    }
    await touch("touchEnd");
  }
  await hold(700);
  await tap(".feature:first-child .photo");
  await hold(1100);
  await tap(".detail [data-save]");
  await hold(770);
  await tap('[data-place="0"]');
  await hold(1100);
  await drag(12, 434, 145, -4, true);
  await hold(460);
  await drag(12, 434, 292, 8);
  await page.waitForSelector(".place", { state: "detached" });
  await hold(380);
  await tap(".detail .back");
  await page.waitForSelector(".detail", { state: "detached" });
  await hold(300);
  await tap("#settings");
  await hold(700);
  await tap('[role="switch"]:nth-child(2)');
  await hold(650);
  const handle = await page.locator(".handle").boundingBox();
  await drag(200, handle.y + 12, 1, handle.height + 225);
  await page.waitForSelector("dialog", {state: "hidden"});
  await hold(300);
  await tap('[data-tab="saved"]');
  await hold(1050);
  await tap('[data-tab="explore"]');
  await hold(670);
  await tap(".sort");
  await hold(760);
  await tap("#choices .choice:nth-child(2)");
  await hold(1000);
  await client.send("Page.stopScreencast");
} finally {
  await browser.close();
  server.close();
}

if (frames.length < 40) throw new Error("Not enough frames to inspect");
const encode = spawn("ffmpeg", [
  "-hide_banner", "-loglevel", "error", "-y", "-framerate", "60", "-f", "image2pipe",
  "-vcodec", "mjpeg", "-i", "-", "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
  "-metadata", "title=Parks • Web motion study",
  "-metadata", "comment=" + readFileSync(new URL("../examples/parks/PHOTOS.md", import.meta.url), "utf8"),
  "-movflags", "+faststart", output,
], {stdio:["pipe","ignore","inherit"]});
const exit = once(encode, "close");
let frame = 0;
for (let i = 0; i < frames.length; i++) {
  const end = frames[i + 1]?.time ?? frames[i].time + 0.65;
  const until = Math.round((end - frames[0].time) * 60);
  while (frame < until) {
    if (!encode.stdin.write(frames[i].jpeg)) await once(encode.stdin, "drain");
    frame++;
  }
}
encode.stdin.end();
if ((await exit)[0]) throw new Error("ffmpeg failed");
console.log(frames.length + " rendered frames, " + (frame / 60).toFixed(2) + " s. " + output);
