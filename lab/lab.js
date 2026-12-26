import {
  Button, Group, HStack, Image, Label, Picker, Section, Slider, Spring, SymbolImage, Text,
  attachGlassSurface, attachMotion, attachSnapDrag, mountView, observeEnvironment, setSliderValue,
} from "/dist/index.js";

const $ = id => document.getElementById(id);
const appearance = Picker({
  id: "appearance", name: "theme", "aria-label": "Appearance", value: "liquidGlass", font: "subheadline",
}, [{ label: "Classic", value: "classic" }, { label: "Liquid Glass", value: "liquidGlass" }]);
const ruler = Image({ id: "ruler", alt: "", draggable: "false" });
const handle = Group({ id: "puck", cornerRadius: 21, cornerStyle: "continuous", "aria-hidden": true },
  SymbolImage([{ shape: "path", attributes: { d: "M8 7L3 12l5 5M16 7l5 5-5 5" } }], 32));
const track = Group({ id: "track" }, ruler, handle);

function adjustment(title, id, min, max, step, value, output) {
  return Label({ for: id }, title, Slider({ id, min, max, step, value }),
    Text({ as: "output", id: output, for: id }));
}

const form = Group({ as: "form", autocomplete: "off" },
  Picker({ name: "preset", "aria-label": "Spring preset", value: "snappy", font: "subheadline" }, [
    { label: "Smooth", value: "smooth" }, { label: "Snappy", value: "snappy" }, { label: "Bouncy", value: "bouncy" },
  ]),
  Group({ class: "controls", font: "subheadline" },
    adjustment("Duration", "duration", .2, 1.2, .05, .5, "seconds"),
    adjustment("Extra bounce", "bounce", -.2, .35, .05, 0, "extra"),
    adjustment("Corner radius", "radius", 0, 32, 1, 21, "pixels")),
  Button({ id: "move", action: move, font: "headline" }, "Move right"));

mountView(document.body, Group({ as: "main" },
  HStack({ as: "header" },
    Text({ as: "h1" }, "Spring Lab"), Button({ id: "reset", action: reset }, "Reset")),
  appearance,
  Section({ class: "stage", cornerRadius: 30, "aria-label": "Spring response" },
    HStack({ class: "readout", font: "subheadline" },
      Group({}, "Peak speed", Text({ as: "strong", id: "speed" })),
      Group({}, "Overshoot", Text({ as: "strong", id: "overshoot" }))),
    Group({ as: "figure" }, $("graph").content,
      HStack({ as: "figcaption", font: "footnote" },
        Text("Position from rest"), Text("Settles in ", Text({ id: "end" })))),
    track),
  Text({ as: "p", font: "subheadline" }, "Drag, or press Move twice to reverse."),
  form));

const motion = attachMotion(handle, { property: "translateX", initialValue: 0 });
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
const themeKey = "spring-lab.theme";
let stopWatching, glass;
function selectTheme(theme) {
  stopWatching?.();
  glass?.dispose();
  stopWatching = observeEnvironment(document.body, { theme, tint: "var(--accent)" });
  glass = theme === "liquidGlass" ? attachGlassSurface(handle, {
    content: track, artwork: "#ruler", material: "clear", cornerStyle: "continuous",
  }) : undefined;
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
  handle.style.borderRadius = cornerRadius + "px";
  motion.spring = Spring[form.elements.preset.value]({ duration, extraBounce });
  plot();
}

function reset() {
  form.reset();
  for (const slider of form.querySelectorAll('input[type="range"]')) setSliderValue(slider, slider.valueAsNumber);
  configure();
  target(false);
  void motion.animate(0, { initialVelocity: 0 });
}
form.addEventListener("input", configure);
configure();
layout();
new ResizeObserver(layout).observe(track);
