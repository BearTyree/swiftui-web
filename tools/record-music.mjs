// Real input and wall-clock video of the isolated example tab. Audio comes
// exclusively from its <audio> element. No microphone or system loopback.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as hold } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startMusic } from "./music.mjs";

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const output = fileURLToPath(new URL("../artifacts/", import.meta.url));

// Keep one recorder alive across seeks, pauses and track changes. The silent
// node makes the recording start before the user's first tap.
async function prepare() {
  const audio = document.querySelector("#audio");
  const context = new AudioContext({ sampleRate: 48000 });
  const mix = context.createMediaStreamDestination();
  const silence = context.createConstantSource();
  silence.offset.value = 0;
  silence.connect(mix);
  silence.start();
  context.createMediaElementSource(audio).connect(mix);
  await context.resume();
  const recorder = new MediaRecorder(mix.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 192000 });
  const chunks = [];
  recorder.ondataavailable = e => chunks.push(e.data);
  const now = () => (performance.timeOrigin + performance.now()) / 1000;
  const start = now();
  recorder.start();

  const frames = [], anchors = [];
  function frame(time) {
    frames.push(time);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.sample = () => {
    if (audio.paused || audio.seeking || audio.currentTime < .5) throw new Error("Expected stable playback");
    anchors.push({ wall: now(), position: audio.currentTime, track: audio.currentSrc.split("/").pop() });
  };
  window.finish = async () => {
    const end = now();
    const stop = new Promise(resolve => recorder.onstop = resolve);
    recorder.stop();
    await stop;
    await context.close();
    const reader = new FileReader();
    const result = new Promise(resolve => reader.onload = () => resolve(reader.result.split(",")[1]));
    reader.readAsDataURL(new Blob(chunks));
    return { base64: await result, start, end, anchors };
  };
  window.beginMotion = () => { frames.length = 0; };
  window.endMotion = () => {
    const dt = frames.slice(1).map((t,i) => t - frames[i]).sort((a,b) => a - b);
    const p = f => Number(dt[Math.floor(dt.length * f)].toFixed(1));
    return { intervals: dt.length, medianMs: p(.5), p95Ms: p(.95), slowestMs: p(.999) };
  };
}

async function capture(url, touch) {
  const width = touch ? 390 : 1440, height = touch ? 844 : 900;
  const scale = touch ? 2 : 1;
  const browser = await chromium.launch({
    ...(existsSync(chrome) ? { channel: "chrome" } : {}),
    args: ["--force-device-scale-factor=" + scale],
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch,
      reducedMotion: "no-preference", colorScheme: "light",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await page.locator("#featuredPlay").waitFor();
    await page.evaluate(prepare);
    await hold(300);
    const client = await page.context().newCDPSession(page);
    const frames = [];
    client.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      void client.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      frames.push({ time: metadata.timestamp, jpeg: Buffer.from(data, "base64") });
    });

    async function press(selector) {
      const control = page.locator(selector);
      if (touch) await control.tap();
      else await control.click({ delay: 87 });
    }
    async function pointer(type, x, y) {
      if (touch) {
        await client.send("Input.dispatchTouchEvent", {
          type: "touch" + type, touchPoints: type === "End" ? [] : [{ x, y, id: 1, force: .5 }],
        });
      } else if (type === "End") {
        await page.mouse.up();
      } else {
        await page.mouse.move(x, y);
        if (type === "Start") await page.mouse.down();
      }
    }
    async function swipe(direction) {
      const box = await page.locator("#cover").boundingBox();
      assert.ok(box?.width > 80, "Artwork must be visible");
      const next = direction === "next", reverse = direction === "reverse";
      const x = box.x + box.width * (next ? .85 : .5), y = box.y + box.height * .38;
      const dx = next ? -box.width * .75 : 0;
      const dy = next ? 0 : reverse ? height * .23 : height * .9 - y;
      await pointer("Start", x, y);
      const start = performance.now();
      for (;;) {
        const t = Math.min(1, (performance.now() - start) / (reverse ? 1000 : 590));
        const p = reverse ? Math.sin(t * Math.PI * .94) : t * t * (3 - 2 * t);
        await pointer("Move", x + p * dx, y + p * dy);
        if (t === 1) break;
        await hold(6);
      }
      await pointer("End");
    }

    const panel = page.locator("#player");
    const sample = () => page.evaluate(() => window.sample());
    const timings = {};
    await client.send("Page.startScreencast", {
      format: "jpeg", quality: 94, everyNthFrame: 1, maxWidth: width * scale, maxHeight: height * scale,
    });
    await hold(860);
    await press("#featuredPlay");
    await hold(1150);
    await sample();
    await page.evaluate(() => window.beginMotion());
    await press("#miniOpen");
    await panel.waitFor();
    await hold(780);
    timings.expand = await page.evaluate(() => window.endMotion());
    await hold(530);
    await page.evaluate(() => window.beginMotion());
    await swipe("reverse");
    await hold(650);
    timings.reverse = await page.evaluate(() => window.endMotion());
    assert.ok(await panel.isVisible(), "Reversed drag should keep the player open");
    await press("#showLyrics");
    await hold(3300);
    await sample();
    await press("#full-seek");
    await hold(1670);
    await sample();
    await press("#showLyrics");
    await hold(670);
    await press("#showQueue");
    await page.locator("#queue").waitFor();
    await hold(1300);
    await press("#closeQueue");
    await page.locator("#queue").waitFor({ state: "hidden" });
    await hold(360);
    await swipe("next");
    await hold(1350);
    await sample();
    await press("#full-next");
    await hold(1500);
    await sample();
    await page.evaluate(() => window.beginMotion());
    await swipe("close");
    await panel.waitFor({ state: "hidden" });
    timings.collapse = await page.evaluate(() => window.endMotion());
    await hold(740);
    await press("#miniOpen");
    await hold(1060);
    await press("#collapse");
    await panel.waitFor({ state: "hidden" });
    await hold(950);
    await sample();
    await client.send("Page.stopScreencast");
    const sound = await page.evaluate(() => window.finish());
    assert.deepEqual(errors, []);
    assert.ok(frames.length >= 100, "Too few frames received from Chrome");
    assert.deepEqual(sound.anchors.map(a => a.track), ["0.mp3", "0.mp3", "0.mp3", "1.mp3", "2.mp3", "2.mp3"]);
    assert.ok(sound.anchors[2].position > 25, "The timeline should seek to the middle of the track");
    console.log(touch ? "Touch" : "Mouse", "requestAnimationFrame intervals during capture", timings);
    return { frames, sound };
  } finally {
    await browser.close();
  }
}

// Cross-correlate short waveform windows against the source MP3s. An anchor
// gives both the playing track's clock and the tab's wall clock. Measuring at
// multiple points catches recorder startup latency, drift and failed seeks.
const rate = 4000;
function decode(file) {
  const { status, stdout, stderr } = spawnSync("ffmpeg", [
    "-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(rate), "-f", "f32le", "-",
  ], { maxBuffer: 8 << 20 });
  assert.equal(status, 0, stderr.toString());
  return new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4);
}
function offsets(file, { anchors }, origin) {
  const recorded = decode(file);
  return anchors.map(({ wall, position, track }) => {
    const source = decode(fileURLToPath(new URL("../examples/music/assets/" + track, import.meta.url)));
    const a = Math.round((position - .36) * rate), b = Math.round((wall - origin - .36) * rate);
    let best = 0, offset = 0;
    for (let delta = -rate * .25; delta <= rate * .25; delta++) {
      let dot = 0, xx = 0, yy = 0;
      for (let i = 0; i < rate * .34; i++) {
        const x = source[a + i], y = recorded[b + i + delta];
        dot += x*y; xx += x*x; yy += y*y;
      }
      const score = dot / Math.sqrt(xx * yy);
      if (score > best) { best = score; offset = delta / rate; }
    }
    assert.ok(best > .7, "Could not match " + track + " to playback, correlation " + best);
    return offset;
  });
}

async function encode({ frames, sound }, touch) {
  const file = join(output, touch ? "coda-touch.mp4" : "coda.mp4");
  const temp = mkdtempSync(join(tmpdir(), "coda-"));
  try {
    const music = join(temp, "sound.webm");
    writeFileSync(music, Buffer.from(sound.base64, "base64"));
    const lags = offsets(music, sound, sound.start).sort((a,b) => a-b);
    const trim = frames[0].time - sound.start + lags[Math.floor(lags.length/2)];
    assert.ok(trim > 0 && trim < 1, "Audio and video clocks disagree");
    const ffmpeg = spawn("ffmpeg", [
      "-v", "error", "-y", "-framerate", "60", "-f", "image2pipe", "-vcodec", "mjpeg", "-i", "-",
      "-i", music, "-af", "atrim=start=" + trim + ",asetpts=PTS-STARTPTS,apad", "-shortest",
      "-c:a", "aac", "-b:a", "192k", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
      "-metadata", "title=Coda • " + (touch ? "Touch" : "Mouse") + " walkthrough", "-movflags", "+faststart", file,
    ], { stdio: ["pipe", "ignore", "inherit"] });
    const status = once(ffmpeg, "close");
    let count = 0;
    for (let i = 0; i < frames.length; i++) {
      const end = frames[i+1]?.time ?? sound.end;
      // Duplicate composited frames over idle periods, without speeding up gestures.
      while (count < Math.round((end - frames[0].time) * 60)) {
        if (!ffmpeg.stdin.write(frames[i].jpeg)) await once(ffmpeg.stdin, "drain");
        count++;
      }
    }
    ffmpeg.stdin.end();
    assert.equal((await status)[0], 0, "ffmpeg failed");
    const errors = offsets(file, sound, frames[0].time).map(offset => Math.round(offset * 1000));
    console.log(frames.length, "composited frames in", (count / 60).toFixed(2) + "s. Audio offsets (ms)", errors, file);
    assert.ok(errors.every(ms => Math.abs(ms) <= 50), "Encoded sound is out of sync");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

mkdirSync(output, { recursive: true });
const server = await startMusic(0);
try {
  const url = "http://127.0.0.1:" + server.address().port + "/";
  for (const touch of [false, true]) await encode(await capture(url, touch), touch);
} finally {
  server.close();
}
