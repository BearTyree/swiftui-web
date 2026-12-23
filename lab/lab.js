import { attachGlassEffect, attachMotion, attachRoundedClip, attachSnapDrag, observeEnvironment, RoundedRectangle, Spring } from "/dist/index.js";

const $ = id => document.getElementById(id);
const form = document.querySelector("form");
const handle = $("puck");
const track = $("track");
const ruler = $("ruler");
const motion = attachMotion(handle, { property: "translateX", initialValue: 0 });
const clip = attachRoundedClip(handle, { cornerRadius: 21 });
let distance = 0;
let right = false;
let detach;

// Keep one source for the visible ticks and the lens. The blank margins
// extend past both stops so overshoot still samples the stage background.
function drawRuler() {
  const width = ruler.clientWidth;
  const origin = (width - distance) / 2;
  const steps = Math.max(5, 5 * Math.round(distance / 42));
  const surface = getComputedStyle(document.querySelector(".stage")).backgroundColor;
  const accent = getComputedStyle($("reset")).color;
  const muted = getComputedStyle(document.querySelector(".readout")).color;
  const marks = [];
  for (let i = -3; i <= steps + 3; i++) {
    const end = i === 0 || i === steps;
    const major = i % 5 === 0;
    const height = end ? 17 : major ? 13 : 7;
    const x = origin + i * distance / steps;
    const alpha = i < 0 || i > steps ? .16 : major ? .8 : .38;
    marks.push(`<path d="M${x} ${32 - height}v${2 * height}" opacity="${alpha}"
      stroke="${major ? accent : muted}" stroke-width="${end ? 3 : major ? 2 : 1.5}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * width}" height="128"
    viewBox="0 0 ${width} 64" stroke-linecap="round">
    <rect width="100%" height="100%" fill="${surface}"/>${marks.join("")}</svg>`;
  ruler.src = "data:image/svg+xml," + encodeURIComponent(svg);
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => requestAnimationFrame(drawRuler));
let lens, lensRadius, frame;
function refreshLens() {
  if (!lens || frame) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    lens?.render();
    if (motion.isAnimating) refreshLens();
  });
}
function configureLens() {
  const radius = document.body.dataset.uiTheme === "liquidGlass" ? $("radius").valueAsNumber : undefined;
  if (radius === lensRadius) return;
  lensRadius = radius;
  lens?.dispose();
  lens = radius === undefined ? undefined : attachGlassEffect($("lens"), { sources: [ruler], radius, finish: "none" });
  refreshLens();
}
// Include pointer cancellations that start a return spring without onTarget.
handle.addEventListener("pointermove", event => {
  if (event.buttons) refreshLens();
}, { passive: true });
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  handle.addEventListener(type, refreshLens, { passive: true });
}
const appearance = $("appearance");
const themeKey = "spring-lab.theme";
let stopWatching;
function selectTheme(theme) {
  stopWatching?.();
  stopWatching = observeEnvironment(document.body, { theme });
  configureLens();
  appearance.querySelector('input[value="' + theme + '"]').checked = true;
}
let initialTheme = "liquidGlass";
try {
  if (localStorage.getItem(themeKey) === "classic") initialTheme = "classic";
} catch { /* The picker still works when storage is disabled. */ }
selectTheme(initialTheme);
appearance.addEventListener("change", event => {
  const theme = event.target.value;
  selectTheme(theme);
  try { localStorage.setItem(themeKey, theme); } catch { /* Session only. */ }
});

function target(isRight) {
  right = isRight;
  $("move").textContent = right ? "Move left" : "Move right";
}

function move() {
  target(!right);
  void motion.animate(right ? distance : 0);
  refreshLens();
}

function layout() {
  const next = Math.max(0, track.clientWidth - handle.offsetWidth);
  if (next === distance && detach) return;
  detach?.();
  distance = next;
  motion.set(right ? distance : 0);
  drawRuler();
  detach = attachSnapDrag(handle, {
    motion, snapPoints: [0, distance], limit: 22, onTarget: point => target(point > 0),
  });
  plot();
}

// A reference curve for an uninterrupted crossing. A real drag can start
// anywhere and carries its own velocity, so its peak speed will differ.
function plot() {
  const { spring } = motion;
  const duration = spring.settlingDuration({ from: 0, to: 1, epsilon: 0.001 });
  let path = "", maxSpeed = 0, peak = 1;
  for (let i = 0; i <= 400; i++) {
    const { value, velocity } = spring.sample({ from: 0, to: 1, time: duration * i / 400 });
    path += (i ? "L" : "M") + (i * 1.5) + " " + (156 - value * 102).toFixed(3);
    maxSpeed = Math.max(maxSpeed, Math.abs(velocity));
    peak = Math.max(peak, value);
  }
  $("curve").setAttribute("d", path);
  $("area").setAttribute("d", path + "L600 156Z");
  $("speed").textContent = Math.round(maxSpeed * distance).toLocaleString() + " px/s";
  $("overshoot").textContent = ((peak - 1) * 100).toFixed(1) + "%";
  $("end").textContent = duration.toFixed(2) + " s";
}

function configure() {
  const duration = $("duration").valueAsNumber;
  const extraBounce = $("bounce").valueAsNumber;
  const cornerRadius = $("radius").valueAsNumber;
  $("seconds").value = duration.toFixed(2) + " s";
  $("extra").value = extraBounce.toFixed(2);
  $("pixels").value = cornerRadius + " px";
  clip.update({ cornerRadius });
  configureLens();
  $("edge").setAttribute("d", RoundedRectangle({
    width: 64, height: 64, inset: 0.8, cornerRadius,
  }).svgPath);
  motion.spring = Spring[form.elements.preset.value]({ duration, extraBounce });
  plot();
}

form.addEventListener("input", configure);
$("move").addEventListener("click", move);
$("reset").addEventListener("click", () => {
  form.reset();
  configure();
  target(false);
  void motion.animate(0, { initialVelocity: 0 });
  refreshLens();
});
configure();
layout();
attachRoundedClip(document.querySelector(".stage"), { cornerRadius: 30 });
new ResizeObserver(layout).observe(track);
