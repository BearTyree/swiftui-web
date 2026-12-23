import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { navigationSpring as spring } from "../dist/navigation.js";

if (process.platform !== "darwin") {
  console.error("This live NavigationStack capture needs macOS and the Swift command line tools.");
  process.exit(1);
}

const probe = fileURLToPath(new URL("./NavigationReference.swift", import.meta.url));
const { runtime, width, reducedMotion, traces } = JSON.parse(execFileSync(
  "xcrun", ["--sdk", "macosx", "swift", probe],
  { encoding: "utf8", timeout: 45_000, stdio: ["ignore", "pipe", "inherit"] },
));
const progress = time => spring.value({ time: Math.max(0, time), from: 0, to: 1 });

function crossing(samples, target) {
  const i = samples.findIndex(([, x]) => x >= target);
  if (i <= 0) throw Error("No measurable slide. Check Reduce Motion and the macOS runtime.");
  const [t0, x0] = samples[i - 1], [t1, x1] = samples[i];
  return t0 + (t1 - t0) * (target - x0) / (x1 - x0);
}

// Compare shape separately from native scheduling latency. Fit one time
// offset per trace, leaving the spring, width and speed fixed.
function compare({ direction, samples }) {
  const points = samples.map(([t, x]) => [t, direction === "push" ? 1 - x / width : x / width]);
  const rms = delay => width * Math.sqrt(points.reduce((sum, [time, x]) =>
    sum + (progress(time - delay) - x) ** 2, 0) / points.length);
  const timing = milestones(points);
  let delay = 0, error = rms(0);
  for (let i = -100; i <= 1000; i++) {
    const candidate = i / 10000;
    const residual = rms(candidate);
    if (residual < error) { delay = candidate; error = residual; }
  }
  return [...timing, delay * 1000, rms(0), error];
}

const milestones = points => [0.5, 0.9, 0.99].map(p => 1000 * crossing(points, p));
const model = Array.from({ length: 1001 }, (_, ms) => [ms / 1000, progress(ms / 1000)]);
console.log(`SwiftUI NavigationStack withAnimation, ${runtime}, ${width} pt, Reduce Motion ${reducedMotion}`);
console.log("50%, 90%, 99% elapsed from path change. Additional columns show alignment shift and position residuals.");
console.log(`Model (duration ${spring.duration}, bounce ${spring.bounce})  ${milestones(model).map(ms => ms.toFixed(1) + " ms").join("   ")}`);
for (const direction of ["push", "pop"]) {
  const runs = traces.filter(trace => trace.direction === direction).map(compare);
  const [half, near, end, shift, raw, aligned] = runs[0].map((_, i) =>
    runs.map(run => run[i]).sort((a, b) => a - b)[1].toFixed(2));
  console.log(`${direction} median of 3  ${half} ms   ${near} ms   ${end} ms   shift ${shift} ms   RMS ${raw} pt   aligned RMS ${aligned} pt`);
}
