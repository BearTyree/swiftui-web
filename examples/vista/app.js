import {
  Spring, attachButtonStyle, attachDragGesture, attachGlassEffect, attachMotion,
  attachPagerMotion, attachPaging, attachRoundedClip, attachSheet, observeEnvironment,
} from "./dist/index.js";
import { symbol } from "./icons.js";

const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
observeEnvironment(document.body);
for (const el of all("[data-symbol]")) symbol(el, el.dataset.symbol);
for (const button of all("button")) {
  attachButtonStyle(button, { pressedScale: .91 });
  if (button.ariaLabel) button.title = button.ariaLabel;
}

const photos = await fetch("./photos.json").then(response => response.json());
// Alternate geography, light and color in the first strip.
const featured = ["yosemite-0","grand-teton-1","olympic","bryce-canyon","glacier-1",
  "joshua-tree","zion-0","acadia-2","yosemite","glacier","joshua-tree-1","olympic-2"];
const sequence = [...featured.map(id => photos.find(photo => photo.id === id)),
  ...photos.filter(photo => !featured.includes(photo.id))];
const wrap = i => (i + sequence.length) % sequence.length;
const url = photo => "./photos/" + photo.id + ".jpg";
const locationName = p => p.park + " National Park, " + p.state;
const track = $("#track"), film = $("#film"), favorite = $("#favorite");
const sources = all("#track img");
let current = Math.max(0, sequence.findIndex(p => p.id === location.hash.slice(1)));
let saved = new Set();
try {
  const ids = JSON.parse(localStorage.getItem("vista.favorites") ?? "[]");
  if (Array.isArray(ids)) saved = new Set(ids);
} catch { /* Private sessions still keep favorites until reload. */ }

function setPhoto(image, photo, active = false) {
  if (image.getAttribute("src") !== url(photo)) image.src = url(photo);
  image.alt = active ? photo.alt : "";
}
function syncTrack() {
  Array.from(track.children).forEach((image, i) => {
    setPhoto(image, sequence[wrap(current + i - 1)], i === 1);
  });
}
syncTrack();
// The sampled image sits underneath this black scrim. Use the same stops
// for the page and for the light reaching the center of each small lens.
const shadeStops = [[0, .34], [.26, 0], [.42, 0], [.6, .18], [.85, .58], [1, .66]];
$(".shade").style.background = "linear-gradient(180deg, " +
  shadeStops.map(([y, alpha]) => `rgb(0 0 0 / ${alpha}) ${100*y}%`).join(", ") + ")";
function backdropBrightness(box) {
  if (document.body.dataset.focus) return 1;
  const y = Math.max(0, Math.min(1, (box.top + box.height / 2) / innerHeight));
  for (let i = 1; i < shadeStops.length; i++) {
    const [start, a] = shadeStops[i - 1], [end, b] = shadeStops[i];
    if (y <= end) return 1 - a - (b - a) * (y - start) / (end - start);
  }
  return 1;
}
const lenses = new Map(all(".glass").map(host => {
  const canvas = document.createElement("canvas");
  canvas.ariaHidden = "true";
  host.prepend(canvas);
  return [host, attachGlassEffect(canvas, {
    // Match the viewer's dark chrome. Keep a constant appearance across a
    // moving seam, even when one photo is much brighter than the other.
    sources, renderer: "webgl2", colorScheme: "dark", backdropBrightness,
    onInkChange(ink) {
      if (ink) host.dataset.ink = ink;
      else delete host.dataset.ink;
    },
  })];
}));
let pending;
function refresh() {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = null;
    if (document.body.dataset.focus) lenses.get($("#focus")).render();
    else lenses.forEach(effect => effect.render());
    if (pager.isAnimating) refresh();
  });
}

function thumbnail(photo, index) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = photo.title;
  button.ariaLabel = photo.title;
  const image = new Image();
  image.draggable = false;
  image.loading = index < 12 ? "eager" : "lazy";
  image.alt = "";
  image.src = url(photo);
  button.append(image);
  button.addEventListener("click", () => select(index));
  film.append(button);
  attachButtonStyle(button);
  attachRoundedClip(image, { cornerRadius: 10 });
  return button;
}
const thumbs = sequence.map(thumbnail);

// Native pan and trackpad scrolling on the strip. Mouse users can also grab
// it or use an ordinary vertical wheel while their pointer is over thumbnails.
let startLeft = 0;
attachDragGesture(film, {
  axis: "horizontal", minimumDistance: 5,
  shouldBegin(event) {
    if (event.pointerType === "touch" || event.ctrlKey) return false;
    startLeft = film.scrollLeft;
    return true;
  },
  onChanged({translation}) { film.scrollLeft = startLeft - translation.x; },
});
film.addEventListener("wheel", event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  const factor = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? film.clientWidth : 1;
  const before = film.scrollLeft;
  film.scrollLeft += event.deltaY * factor;
  if (film.scrollLeft !== before) event.preventDefault();
}, { passive: false });

const rise = attachMotion($("#caption"), { property: "translateY", initialValue: 0, spring: Spring.snappy({ duration: .31 }) });
const fade = attachMotion($("#caption"), { property: "opacity", initialValue: 1, spring: Spring.smooth({ duration: .27 }) });
const pop = attachMotion(favorite.querySelector("svg"), {
  property: "scale", initialValue: 1, spring: Spring.bouncy({ duration: .34 }),
});
function syncFavorite() {
  const selected = saved.has(sequence[current].id);
  favorite.ariaPressed = String(selected);
  favorite.ariaLabel = favorite.title = selected ? "Remove from favorites" : "Add to favorites";
}
function caption(animate) {
  const photo = sequence[current];
  $("#title").textContent = photo.title;
  $("#location").textContent = locationName(photo);
  document.title = photo.title + " — Vista";
  syncFavorite();
  const selected = thumbs[current];
  for (const thumb of thumbs) {
    if (thumb === selected) thumb.setAttribute("aria-current", "true");
    else thumb.removeAttribute("aria-current");
    thumb.tabIndex = thumb === selected ? 0 : -1;
  }
  film.scrollTo({
    left: selected.offsetLeft - thumbs[0].offsetLeft + (selected.offsetWidth - film.clientWidth) / 2,
    behavior: animate && !reduced.matches ? "smooth" : "instant",
  });
  if (animate) {
    rise.set(13);
    fade.set(.22);
    rise.animate(0);
    fade.animate(1);
  }
}
caption(false);

// Recycle only the far tile so the other photos keep their decoded images.
function showPhoto(index, direction) {
  if (direction > 0) track.append(track.firstElementChild);
  else track.prepend(track.lastElementChild);
  current = index;
  syncTrack();
  caption(true);
  history.replaceState(null, "", "#" + sequence[current].id);
}
const pager = attachPagerMotion(track, {
  onStep: direction => showPhoto(wrap(current + direction), direction),
  onUpdate: refresh,
});
attachPaging($("#viewer"), pager);
function select(index) {
  if (index !== current) pager.step(Math.sign(index - current), direction => showPhoto(index, direction));
}
$("#next").onclick = () => pager.step(1);
$("#previous").onclick = () => pager.step(-1);
$("#explore").onclick = () => select(0);
window.addEventListener("hashchange", () => {
  const index = sequence.findIndex(photo => photo.id === location.hash.slice(1));
  if (index >= 0) select(index);
});
favorite.onclick = () => {
  const {id} = sequence[current];
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  try { localStorage.setItem("vista.favorites", JSON.stringify([...saved])); } catch {}
  syncFavorite();
  pop.set(.72);
  pop.animate(1);
};

function toggleFocus() {
  const active = !document.body.dataset.focus;
  if (active) document.body.dataset.focus = "true";
  else delete document.body.dataset.focus;
  for (const el of all(".brand,nav,#search,footer")) el.inert = active;
  const button = $("#focus");
  button.ariaLabel = button.title = active ? "Show controls" : "Hide controls";
  button.ariaPressed = String(active);
  symbol(button, active ? "compress" : "expand");
  refresh();
}
$("#focus").onclick = toggleFocus;
$("#viewer").addEventListener("click", event => {
  if (!event.target.closest("button, header, footer")) toggleFocus();
});

function sheet(dialog) {
  const controller = attachSheet(dialog, {
    panel: dialog.querySelector(".panel"),
    backdrop: dialog.querySelector(".backdrop"),
    handle: dialog.querySelector(".handle"),
  });
  dialog.querySelector(".close").onclick = () => controller.dismiss();
  return controller;
}
const collection = sheet($("#collection")), details = sheet($("#details"));
const query = $("#query"), results = $("#results");
let mode;
function showInfo() {
  const photo = sequence[current];
  $("#place").textContent = photo.title;
  $("#region").textContent = locationName(photo);
  $("#story").textContent = photo.description;
  $("#author").textContent = photo.author;
  $("#author").href = photo.source;
  $("#license").textContent = photo.license;
  $("#license").href = photo.licenseURL;
  $(".description").scrollTop = 0;
  details.present();
}
$("#info").onclick = showInfo;

function showResults() {
  const filter = query.value.trim().toLowerCase();
  const fragment = document.createDocumentFragment();
  for (const photo of photos) {
    if (mode === "Favorites" && !saved.has(photo.id)) continue;
    if (!(photo.title + " " + locationName(photo)).toLowerCase().includes(filter)) continue;
    const button = document.createElement("button");
    const image = new Image();
    image.alt = "";
    image.src = url(photo);
    const title = document.createElement("strong");
    title.textContent = photo.title;
    const place = document.createElement("small");
    place.textContent = photo.park === photo.title ? photo.state : photo.park;
    button.append(image, title, place);
    button.onclick = () => {
      select(sequence.indexOf(photo));
      collection.dismiss();
    };
    attachButtonStyle(button);
    fragment.append(button);
  }
  results.replaceChildren(fragment);
  $(".results-scroll").scrollTop = 0;
  $("#empty").hidden = results.childElementCount > 0;
  if (!results.childElementCount) {
    symbol($("#empty-symbol"), filter ? "search" : "heart");
    $("#empty h3").textContent = filter ? "No photos found" : "No favorites yet";
    $("#empty p").textContent = filter ? "Try another park, place or state." : "Select the heart on a photo to keep it here.";
    $("#reset").textContent = filter ? "Clear search" : "Browse library";
  }
}
function browse(section) {
  mode = section;
  $("#heading").textContent = section;
  query.value = "";
  showResults();
  collection.present();
  if (section === "Search") query.focus({ preventScroll: true });
}
query.oninput = showResults;
$("#reset").onclick = () => {
  if (!query.value.trim()) return browse("Library");
  query.value = "";
  showResults();
  query.focus();
};
$("#library").onclick = () => browse("Library");
$("#favorites").onclick = () => browse("Favorites");
$("#search").onclick = () => browse("Search");

document.addEventListener("keydown", event => {
  if ($("dialog[open]") || event.defaultPrevented || event.altKey || event.metaKey ||
      event.ctrlKey || event.isComposing) return;
  const actions = {
    ArrowLeft: () => pager.step(-1), ArrowRight: () => pager.step(1),
    Home: () => select(0), End: () => select(sequence.length - 1),
    Escape: () => document.body.dataset.focus && toggleFocus(),
    "/": () => browse("Search"), i: showInfo, f: toggleFocus,
  };
  if (!Object.hasOwn(actions, event.key)) return;
  event.preventDefault();
  actions[event.key]();
  if (film.contains(document.activeElement)) thumbs[current].focus({ preventScroll: true });
});
