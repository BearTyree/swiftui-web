// macOS: npm run build && node tools/measure-interaction.mjs
// BROWSER=webkit selects Playwright's WebKit. No SwiftUI window or synthetic clock.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { getFixture } from "./compare-native.mjs";
import { startLab } from "./lab.mjs";

if (process.platform !== "darwin") throw new Error("Live comparison requires macOS and SwiftUI. Use npm test for saved traces.");
const fixture = getFixture("interaction.json", "InteractionReference.swift");
const source = [20, 736, 52, 52], destination = [29, 110, 332, 332];

async function record(page, url) {
  const box = ([x, y, w, h]) => `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  await page.route(url, route => route.fulfill({
    contentType: "text/html", body: `<!doctype html>
      <div id="thumb" style="${box(source)}"></div>
      <div id="cover" style="${box(destination)};background:linear-gradient(45deg,teal,salmon)"></div>`,
  }));
  await page.goto(url);
  return page.evaluate(async ({ duration, releases }) => {
    const { Spring } = await import("/dist/spring.js");
    const { interactiveTransition } = await import("/dist/interactive.js");
    const { matchedGeometryEffect } = await import("/dist/matched.js");
    const element = document.getElementById("cover");
    const effect = matchedGeometryEffect(element, document.getElementById("thumb"), { sourceRadius: 6, radius: 18 });
    const bounds = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const runs = [];
    for (const { from, initialVelocity, legs } of releases) {
      // Read driver inputs at real RAF ticks. Never replace performance.now,
      // seek the animation, or assume a refresh rate.
      const spring = Spring.snappy({ duration });
      const sample = spring.sample.bind(spring);
      let frame;
      spring.sample = input => {
        const result = sample(input);
        frame = { time: input.time, ...result };
        return result;
      };
      const traces = [], promises = [];
      const motion = interactiveTransition(progress => {
        effect.set(progress);
        if (!frame) return; // Initialization, drag and final snap use direct values.
        const { time } = frame;
        traces.at(-1).push({ ...frame, box: bounds() });
        frame = undefined;
        const leg = legs[traces.length - 1];
        if (traces.length < legs.length && time >= leg.frames.at(-1).time) play();
      }, { spring });
      function play() {
        const leg = legs[traces.length];
        traces.push([]);
        promises.push(motion.animate(leg.to));
      }
      motion.set(from, initialVelocity);
      play();
      for (let i = 0; i < legs.length; i++) {
        const expected = i === legs.length - 1 ? "finished" : "interrupted";
        if (await promises[i] !== expected) throw Error("Unexpected cover transition result");
      }
      runs.push({ traces, end: bounds() });
      motion.dispose();
    }
    effect.dispose();
    return runs;
  }, fixture);
}

function compare(runs) {
  const times = runs.map(run => run.traces.map(trace => {
    assert.ok(trace.length >= 3, "Too few frames to measure a leg");
    return trace.map(frame => frame.time);
  }));
  const probe = fileURLToPath(new URL("InteractionReference.swift", import.meta.url));
  const native = JSON.parse(execFileSync("xcrun", ["--sdk", "macosx", "swift", probe, "--frames"], {
    input: JSON.stringify(times), encoding: "utf8", timeout: 30000,
  }));
  const peak = { box: 0, value: 0, velocity: 0, acceleration: 0 };
  const intervals = [];
  let count = 0;
  for (const [i, { traces, end }] of runs.entries()) {
    const { legs } = native.releases[i];
    for (const [j, trace] of traces.entries()) {
      for (const [k, frame] of trace.entries()) {
        const expected = legs[j].frames[k];
        if (k) intervals.push(1000 * (frame.time - trace[k - 1].time));
        for (const key of ["value", "velocity", "acceleration"]) {
          peak[key] = Math.max(peak[key], Math.abs(frame[key] - expected[key]));
        }
        for (const [axis, pixel] of frame.box.entries()) {
          const target = source[axis] + (destination[axis] - source[axis]) * expected.value;
          peak.box = Math.max(peak.box, Math.abs(pixel - target));
        }
        count++;
      }
    }
    const expectedEnd = legs.at(-1).to ? destination : source;
    assert.ok(end.every((n, k) => Math.abs(n - expectedEnd[k]) < 0.05), "Incorrect final bounds");
  }
  intervals.sort((a, b) => a - b);
  const quantile = q => intervals[Math.floor(q * intervals.length)].toFixed(1);
  console.log(`SwiftUI.Spring.snappy on ${native.runtime}. 52 → 332 CSS px cover, 3 releases, 2 reversals.`);
  console.log(`${count} RAF samples. Frame interval median ${quantile(.5)} ms, p95 ${quantile(.95)} ms.`);
  console.log(`Peak observed DOM box error ${peak.box.toPrecision(3)} CSS px across x, y, width and height.`);
  console.log(`Peak spring errors in normalized progress: position ${peak.value.toExponential(2)}, velocity ${peak.velocity.toExponential(2)}/s, acceleration ${peak.acceleration.toExponential(2)}/s².`);
  console.log("The SwiftUI reference samples the spring at observed browser times. Derivatives describe the model, not display timing or touch latency.");
  assert.ok(peak.box < 0.05 && peak.value < 1e-11 && peak.velocity < 1e-10 && peak.acceleration < 1e-7);
}

const server = await startLab(0);
let browser;
try {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = process.env.BROWSER === "webkit" ? await webkit.launch()
    : await chromium.launch(existsSync(chrome) ? { channel: "chrome" } : {});
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, reducedMotion: "no-preference" });
  console.log(`Headless ${browser.browserType().name()} ${browser.version()}, 390 × 844 @3×`);
  const runs = await record(page, `http://127.0.0.1:${server.address().port}/cover`);
  compare(runs);
} finally {
  await browser?.close();
  server.close();
}
