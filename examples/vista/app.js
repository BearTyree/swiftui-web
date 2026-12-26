import {
  Button, Canvas, FullScreenCover, Grid, Group, HStack, Image, Label, ScrollView, Section,
  Spring, TabBar, Text, TextField, Toolbar, VStack, attachGlassEffect, attachMotion,
  attachPagerMotion, attachPaging, attachScrollDrag, attachSheet, clipShape, mountView, observeEnvironment,
  symbolTransition,
} from "./dist/index.js";
import { symbol } from "./icons.js";

const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
observeEnvironment(document.body);
async function loadPhotos() {
  const response = await fetch("./photos.json").catch(() => null);
  const photos = response?.ok ? await response.json().catch(() => null) : null;
  if (Array.isArray(photos) && photos.length) return photos;
  await new Promise(retry => {
    const notice = mountView(document.body, VStack({as: "main", class: "retry", spacing: 12},
      Text({as: "p", role: "alert"}, "The photo library couldn’t load."),
      Button("Try again", () => { notice.dispose(); retry(); })));
  });
  return loadPhotos();
}
const photos = await loadPhotos();

function tool(id, label, name, action, options = {}) {
  return Button({id, action, title: label, "aria-label": label, pressedScale: .91, ...options}, symbol(name));
}

function tab(id, label, name, action, options) {
  const button = tool(id, label, name, action, options);
  button.append(Text(label));
  return button;
}

function photoSheet(id, heading, ...content) {
  return FullScreenCover({id, "aria-labelledby": heading},
    Group({class: "backdrop"}),
    Section({class: "panel"},
      Group({class: "handle", "aria-hidden": true}),
      HStack({class: "bar"},
        Text({as: "h2", id: heading}),
        Button({class: "close", "aria-label": "Close", pressedScale: .91}, symbol("close"))),
      ...content));
}

// The photo controls share the live, moving image sources below. Each toolbar
// uses that lens instead of stacking it over the default page material.
const viewer = Group({as: "main", id: "viewer", "aria-label": "National park photographs", "aria-roledescription": "carousel"},
  Group({id: "track"},
    Image({draggable: "false", alt: ""}), $("#opening"), Image({draggable: "false", alt: ""})),
  Group({class: "shade"}),
  Grid({as: "header"},
    TabBar({class: "glass", glass: false, "aria-label": "Photos"},
      tab("explore", "Explore", "compass", () => select(0), {"aria-current": "page"}),
      tab("library", "Library", "grid", () => browse("Library"), {"aria-haspopup": "dialog"}),
      tab("favorites", "Favorites", "heart", () => browse("Favorites"), {"aria-haspopup": "dialog"})),
    HStack({class: "utilities"},
      tool("search", "Search photos", "search", () => browse("Search"), {class: "glass", "aria-haspopup": "dialog"}),
      tool("focus", "Hide controls", "expand", toggleFocus, {class: "glass", "aria-pressed": false}))),
  Group({as: "footer"},
    HStack({class: "meta"},
      VStack({id: "caption", alignment: "leading", "aria-live": "polite", "aria-atomic": true},
        Text({as: "h1", id: "title"}), Text({as: "p", id: "location"})),
      Toolbar({class: "glass actions", glass: false},
        tool("favorite", "Add to favorites", "heart", toggleFavorite, {"aria-pressed": false}),
        tool("info", "Photo information", "info", showInfo, {"aria-haspopup": "dialog"}))),
    Toolbar({class: "transport", glass: false},
      tool("previous", "Previous photo", "left", () => pager.step(-1), {class: "glass"}),
      ScrollView({id: "film", "data-paging-ignore": true, "aria-label": "Photo thumbnails", role: "group"}),
      tool("next", "Next photo", "right", () => pager.step(1), {class: "glass"}))));

const hint = "Search parks, places or states";
const collectionSheet = photoSheet("collection", "heading",
  Label({class: "field"}, symbol("search"),
    TextField({type: "search", id: "query", autocomplete: "off", placeholder: hint, "aria-label": hint}, showResults)),
  ScrollView({class: "results-scroll"},
    Grid({id: "results"}),
    Group({id: "empty", hidden: true, role: "status"},
      Group({id: "empty-symbol"}), Text({as: "h3"}), Text({as: "p"}),
      Button({id: "reset", action: resetResults}))));
const external = {as: "a", target: "_blank", rel: "noopener"};
const detailsSheet = photoSheet("details", "place",
  ScrollView({class: "description"},
    Text({as: "p", id: "region"}), Text({as: "p", id: "story"}),
    Text({as: "p", class: "credit"}, "Photograph by ", Text({...external, id: "author"}),
      " · ", Text({...external, id: "license"})),
    Text({...external, class: "credits", href: "./PHOTOS.md"}, "All photo credits")));
mountView(document.body, viewer, collectionSheet, detailsSheet);

// Alternate geography, light and color in the first strip.
const featured = ["yosemite-0","grand-teton-1","olympic","bryce-canyon","glacier-1",
  "joshua-tree","zion-0","acadia-2","yosemite","glacier","joshua-tree-1","olympic-2"];
const sequence = [...featured.map(id => photos.find(photo => photo.id === id)).filter(Boolean),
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
  const canvas = Canvas({"aria-hidden": true});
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
  const button = clipShape(Button({title: photo.title, "aria-label": photo.title, action: () => select(index)},
    Image({src: url(photo), alt: "", draggable: "false", loading: index < 12 ? "eager" : "lazy"})),
    {layer: "content", cornerRadius: 10});
  film.append(button);
  return button;
}
const thumbs = sequence.map(thumbnail);

attachScrollDrag(film, {verticalWheel: true});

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
  $("#location").textContent = photo.title === photo.park ? photo.state : locationName(photo);
  document.title = photo.title + " · Vista";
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
attachPaging(viewer, pager);
function select(index) {
  if (index !== current) pager.step(Math.sign(index - current), direction => showPhoto(index, direction));
}
window.addEventListener("hashchange", () => {
  const index = sequence.findIndex(photo => photo.id === location.hash.slice(1));
  if (index >= 0) select(index);
});
function toggleFavorite() {
  const {id} = sequence[current];
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  try { localStorage.setItem("vista.favorites", JSON.stringify([...saved])); } catch {}
  syncFavorite();
  pop.set(.72);
  pop.animate(1);
}

const controls = all(".shade,nav,#search,footer").map(node => ({
  node,
  opacity: attachMotion(node, {property: "opacity", initialValue: 1, spring: Spring.smooth({duration: .25})}),
}));
const navOffset = attachMotion($("nav"), {property: "translateY", initialValue: 0});
const footerOffset = attachMotion($("footer"), {property: "translateY", initialValue: 0});
function toggleFocus() {
  const active = !document.body.dataset.focus;
  if (active) document.body.dataset.focus = "true";
  else delete document.body.dataset.focus;
  for (const {node, opacity} of controls) {
    node.inert = active;
    opacity.animate(active ? 0 : 1);
  }
  navOffset.animate(active ? -14 : 0);
  footerOffset.animate(active ? 24 : 0);
  const button = $("#focus");
  button.ariaLabel = button.title = active ? "Show controls" : "Hide controls";
  button.ariaPressed = String(active);
  symbolTransition(button, symbol(active ? "compress" : "expand"));
  refresh();
}
viewer.addEventListener("click", event => {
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
const collection = sheet(collectionSheet), details = sheet(detailsSheet);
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

function showResults() {
  const filter = query.value.trim().toLowerCase();
  const fragment = document.createDocumentFragment();
  for (const photo of photos) {
    if (mode === "Favorites" && !saved.has(photo.id)) continue;
    if (!(photo.title + " " + locationName(photo)).toLowerCase().includes(filter)) continue;
    fragment.append(Button({action: () => {
      select(sequence.indexOf(photo));
      collection.dismiss();
    }},
      Image({src: url(photo), alt: "", loading: "lazy"}),
      Text({as: "strong"}, photo.title),
      Text({as: "small"}, photo.park === photo.title ? photo.state : photo.park)));
  }
  results.replaceChildren(fragment);
  $(".results-scroll").scrollTop = 0;
  $("#empty").hidden = results.childElementCount > 0;
  if (!results.childElementCount) {
    $("#empty-symbol").replaceChildren(symbol(filter ? "search" : "heart"));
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
function resetResults() {
  if (!query.value.trim()) return browse("Library");
  query.value = "";
  showResults();
  query.focus();
}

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
