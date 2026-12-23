import { performance } from "node:perf_hooks";
import { DragGesture, Spring, roundedRectangle, springKeyframes } from "../dist/index.js";

const warmup = 20, batches = 61;
const spring = Spring.snappy();
const travel = { from: 0, to: 390, epsilon: 0.05 };
const gesture = new DragGesture({ minimumDistance: 0 });
gesture.begin({ x: 0, y: 0, time: 0 });
let checksum = 0;

// Percentiles of batch means keep timer overhead small for sub-microsecond work.
function measure(name, count, operation) {
  const times = [];
  let index = 0;
  for (let batch = 0; batch < warmup + batches; batch++) {
    let total = 0;
    const start = performance.now();
    for (let i = 0; i < count; i++) total += operation(++index);
    const elapsed = performance.now() - start;
    checksum += total;
    if (batch >= warmup) times.push(elapsed * 1000 / count);
  }
  times.sort((a, b) => a - b);
  const percentile = p => times[Math.ceil(p * batches) - 1].toFixed(3);
  console.log(`${name.padEnd(24)} ${count} ops/batch   median ${percentile(0.5)} µs   p95 ${percentile(0.95)} µs`);
}

console.log(`Node ${process.version} ${process.platform}/${process.arch}, ${warmup} warmup + ${batches} measured batches`);
console.log("CPU work per operation, excluding DOM, rendering and browser animation setup");
measure("Spring sample", 20_000, i => {
  const state = spring.sample({ from: 0, to: 390, time: (i % 120) / 120 });
  return state.value + state.velocity + state.acceleration;
});
measure("390px keyframe sequence", 50, () => {
  const { frames, duration } = springKeyframes(spring, travel);
  return frames.length + frames[frames.length >> 1].value + duration;
});
measure("G² rounded path", 256, i => {
  const path = roundedRectangle({ width: 320 + (i % 128) / 8, height: 64, cornerRadius: 22 });
  return path.svgPath.length;
});
measure("Drag update at 120 Hz", 3_000, i => {
  const state = gesture.move({ x: 390 - Math.abs((i * 5) % 780 - 390), y: 0, time: i / 120 });
  return state.predictedEndTranslation.x;
});
if (!Number.isFinite(checksum)) throw new Error("Non-finite benchmark result");
console.log(`Checksum ${checksum.toFixed(3)}`);
