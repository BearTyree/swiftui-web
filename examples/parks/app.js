import {
  animateLayout, attachButtonStyle, attachDragGesture, attachMotion, attachNavigationStack, attachTabView,
  attachRoundedClip, attachSheet, observeEnvironment, RoundedRectangle, Spring,
} from "/dist/index.js";
import { icon } from "./icons.js";

const $ = (selector, scope = document) => scope.querySelector(selector);
const all = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const sample = await fetch("/parks.json").then(r => r.json());
const byID = new Map(sample.map(park => [park.id, park]));
const titleOrder = (a, b) => a.name.localeCompare(b.name);
const photos = sample.slice(0, 3);
const home = $("#home"), slides = $("#slides"), dots = $("#dots");
const search = $('#search input');
const tabs = all("nav button");
const named = id => document.getElementById(id);

function get(key) {
  try { return localStorage.getItem("parks." + key); } catch { return null; }
}
function remember(key, value) {
  try { localStorage.setItem("parks." + key, value); } catch { /* Session-only in private contexts. */ }
}
const saved = new Set((get("saved") || "").split(",").filter(id => byID.has(id)));
let compact = get("compact") === "true";
let glass = get("theme") !== "classic";
let order = get("order") || "name";
let stopObserving;
function applyTheme() {
  stopObserving?.();
  stopObserving = observeEnvironment(document.body, { theme: glass ? "liquidGlass" : "classic" });
}
applyTheme();
home.classList.toggle("compact", compact);
// Reuse the exact G² paths across all fixed-size thumbnails. Only the fluid
// featured photos and the sheet need resize observation.
for (const [size, cornerRadius] of [[66, 14], [48, 10], [43, 10]]) {
  const {clipPath} = RoundedRectangle({ width: size, height: size, cornerRadius });
  document.body.style.setProperty("--thumbnail-" + size, clipPath);
}

function element(tag, className, html) {
  const node = document.createElement(tag);
  node.className = className;
  node.innerHTML = html;
  return node;
}
function bindButtons(scope) {
  for (const button of all("button", scope)) {
    if (button.matches("#dots button")) continue;
    const pressedScale = button.matches(".round, nav button") ? 0.89 : button.matches(".photo") ? 0.985 : 0.975;
    attachButtonStyle(button, { pressedScale });
  }
}
function image(park, index) {
  const file = park.id + (index === undefined ? "" : "-" + index);
  return '<img draggable="false" alt="" src="/photos/' + file + '.jpg">';
}
function state(park) {
  return '<span class="state">' + icon("pin") + park.state + '</span>';
}
function saveButton(park) {
  return '<button class="round material" data-save="' + park.id + '" aria-label="Save ' + park.name +
    '" aria-pressed="' + saved.has(park.id) + '">' + icon("bookmark") + '</button>';
}
function pulse(el) {
  if (!el || reduce.matches) return;
  const spring = attachMotion(el, { property: "scale", initialValue: 0.68 });
  void spring.animate(1, { spring: Spring.bouncy({ duration: 0.27, extraBounce: 0.16 }) })
    .then(() => spring.dispose());
}
function toggleSaved(id) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  remember("saved", [...saved].join(","));
  for (const item of all("[data-save]")) {
    if (item.dataset.save !== id) continue;
    item.setAttribute("aria-pressed", saved.has(id));
    // Replace the symbol so consecutive taps can interrupt a previous pulse.
    item.innerHTML = icon("bookmark");
    pulse($("svg", item));
  }
  refreshList("saved");
  if (order === "saved") refreshList("explore");
}
for (const node of all("[data-icon]")) node.innerHTML = icon(node.dataset.icon);

// Featured photos use the browser's native horizontal scrolling and snapping.
for (const [i, park] of photos.entries()) {
  const card = element("div", "feature",
    '<button class="photo" data-park="' + park.id + '" aria-label="Open ' + park.name + '">' +
    image(park) + '<span class="caption"><b>' + park.name + '</b>' + state(park) + '</span></button>' + saveButton(park));
  slides.append(card);
  attachRoundedClip($(".photo", card), { cornerRadius: 24 });
  const dot = element("button", "", "");
  dot.setAttribute("aria-label", "Show " + park.name);
  dot.onclick = () => reveal(i);
  dots.append(dot);
}
function step() {
  return slides.children[1].offsetLeft - slides.children[0].offsetLeft;
}
function reveal(index) {
  slides.scrollTo({ left: step() * index, behavior: reduce.matches ? "instant" : "smooth" });
}
function updateDots() {
  const index = Math.round(slides.scrollLeft / step());
  [...dots.children].forEach((dot, i) => {
    if (i === index) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
}
slides.addEventListener("scroll", updateDots, { passive: true });
updateDots();
if (matchMedia("(pointer:fine)").matches) {
  let start;
  function finish(projected) {
    if (start === undefined) return;
    const position = Math.round((start - projected) / step());
    slides.style.removeProperty("scroll-snap-type");
    start = undefined;
    reveal(Math.max(0, Math.min(photos.length - 1, position)));
  }
  attachDragGesture(slides, {
    axis: "horizontal",
    onChanged(drag, event) {
      if (event.pointerType !== "mouse") return;
      start ??= slides.scrollLeft;
      slides.style.scrollSnapType = "none";
      slides.scrollLeft = start - drag.translation.x;
    },
    onEnded(drag) { finish(drag.predictedEndTranslation.x); },
    onCancelled() { finish(0); },
  });
}

// Preserve row identity across sorting and filtering so their frames can move.
const rows = new Map();
function rowFor(tab, park) {
  const key = tab + park.id;
  if (!rows.has(key)) {
    const row = element("li", "", '<button class="row" data-park="' + park.id + '">' + image(park) +
      '<span class="row-text"><b>' + park.name + '</b><small>' + park.state +
      '</small></span>' + icon("next") + '</button>');
    bindButtons(row);
    rows.set(key, row);
  }
  return rows.get(key);
}
function refreshList(tab) {
  const section = named(tab);
  const list = $(".list", section);
  const query = tab === "search" ? search.value.trim().toLowerCase() : "";
  const parks = sample.filter(p => {
    if (tab === "saved" && !saved.has(p.id)) return false;
    return !query || [p.name, p.state, ...p.places.map(place => place.name)]
      .some(s => s.toLowerCase().includes(query));
  });
  parks.sort((a, b) => {
    if (tab === "explore" && order === "state") return a.state.localeCompare(b.state) || titleOrder(a, b);
    if (tab === "explore" && order === "saved") return Number(saved.has(b.id)) - Number(saved.has(a.id)) || titleOrder(a, b);
    return titleOrder(a, b);
  });
  const next = parks.map(p => rowFor(tab, p));
  const update = () => {
    list.replaceChildren(...next);
    const empty = $(".empty", section);
    if (empty) empty.hidden = !!next.length;
  };
  if (section.hidden || home.inert) update();
  else void animateLayout(list.children, update);
}
for (const tab of tabs) refreshList(tab.dataset.tab);
search.addEventListener("input", () => refreshList("search"));
bindButtons($("header"));
bindButtons($("nav"));
bindButtons($("#featured"));

const tabView = attachTabView({
  tabs: tabs.map(button => ({ button, panel: named(button.dataset.tab) })),
  indicator: $("#indicator"),
  onSelect(index, repeated) {
    const name = tabs[index].dataset.tab;
    if (repeated) named(name).scrollTo({ top: 0, behavior: reduce.matches ? "instant" : "smooth" });
    if (name === "search") search.focus({ preventScroll: true });
  },
});
$("#discover").onclick = () => tabView.select(0);

// A page remains mounted under the next one, retaining scroll and focus state.
let awaitingBack = false;
let pendingOpen;
function back() {
  if (awaitingBack) return;
  awaitingBack = true;
  history.back();
}
const stack = attachNavigationStack($("#stack"), home, {
  onPop(page, reason) {
    if (reason === "gesture") back();
  },
});
function buildPage(park, placeIndex) {
  const place = park.places[placeIndex];
  const name = place?.name ?? park.name;
  const links = place
    ? '<button class="link" data-return>' + icon("mountains") + 'More in ' + park.name + icon("next") + '</button>'
    : '<h2>Places to see</h2>' + park.places.map((p, i) =>
      '<button class="link" data-place="' + i + '">' + image(park, i) + p.name + icon("next") + '</button>').join("");
  const page = element("article", place ? "page place" : "page detail",
    '<div class="scroll" data-navigation-scroll><div class="cover">' + image(park, placeIndex) + '</div>' +
    '<div class="story"><h1>' + name + '</h1>' +
    (place ? '<span class="state">' + park.name + ' National Park</span>' : state(park)) +
    '<p>' + (place ?? park).description + '</p>' + links + '</div></div>' +
    '<div class="toolbar"><button class="round material back" aria-label="Back">' + icon("back") +
    '</button><strong aria-hidden="true">' + name + '</strong>' + saveButton(park) + '</div>');
  page.dataset.id = park.id;
  page.setAttribute("aria-label", name);
  const scroller = $(".scroll", page);
  const toolbar = $(".toolbar", page);
  const title = $("h1", page);
  scroller.addEventListener("scroll", () => {
    toolbar.classList.toggle("solid", title.getBoundingClientRect().bottom <= toolbar.getBoundingClientRect().bottom);
  }, { passive: true });
  bindButtons(page);
  return page;
}
function show(park, index, source) {
  const page = buildPage(park, index);
  void stack.push(page, { focus: $(".back", page), source, sourceRadius: 24 });
}
function go(park, index, source) {
  // An edge swipe commits visually before the browser delivers popstate.
  // A new tap in that window should open on the restored history entry.
  if (awaitingBack) {
    pendingOpen = () => go(park, index, source);
    return;
  }
  const suffix = index === undefined ? "" : "/" + index;
  history.pushState({ park: park.id, index }, "", "#/" + park.id + suffix);
  show(park, index, source);
}
const deepLink = /^#\/([a-z-]+)(?:\/(\d+))?$/.exec(location.hash);
const initialPark = byID.get(deepLink?.[1]);
const initialIndex = initialPark?.places[Number(deepLink?.[2])] ? Number(deepLink[2]) : undefined;
const restoring = initialPark && history.state?.park === initialPark.id && history.state.index === initialIndex;
if (!restoring) history.replaceState({}, "", location.pathname + location.search);
if (initialPark) {
  const presentRoute = restoring ? show : go;
  presentRoute(initialPark);
  if (initialIndex !== undefined) presentRoute(initialPark, initialIndex);
}
window.addEventListener("popstate", event => {
  awaitingBack = false;
  if (dialog.open) void sheet.dismiss();
  const park = byID.get(event.state?.park);
  const requested = event.state?.index;
  const index = Number.isInteger(requested) && park?.places[requested] ? requested : undefined;
  const depth = !park ? 1 : index === undefined ? 2 : 3;
  while (stack.depth > depth) void stack.pop();
  if (stack.depth === 1 && park) show(park);
  if (stack.depth === 2 && depth === 3) show(park, index);
  const next = pendingOpen;
  pendingOpen = undefined;
  next?.();
});
$("#stack").addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button || button.closest("[inert]")) return;
  if (button.hasAttribute("data-save")) toggleSaved(button.dataset.save);
  else if (button.dataset.park) {
    go(byID.get(button.dataset.park), undefined, button.closest(".feature") ?? undefined);
  } else if (button.hasAttribute("data-place")) {
    go(byID.get(stack.current.dataset.id), Number(button.dataset.place));
  } else if (button.matches(".back, [data-return]")) back();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !dialog.open && stack.depth > 1 && !e.repeat) back();
});

// Settings and sorting share one draggable presentation.
const dialog = $(".sheet"), choices = $("#choices");
attachRoundedClip($(".panel"), { cornerRadii: { topLeading: 32, topTrailing: 32 } });
const sheet = attachSheet(dialog, {
  panel: $(".panel"), handle: $(".handle"), backdrop: $(".backdrop"),
});
function present(title, content) {
  $("#sheet-title").textContent = title;
  choices.replaceChildren(...content);
  $(".panel").scrollTop = 0;
  bindButtons(choices);
  void sheet.present();
}
function choice(title, onSelect) {
  const button = element("button", "choice", title);
  button.onclick = onSelect;
  return button;
}
function toggle(label, value, update) {
  const button = choice(label + '<span class="switch"></span>', () => {
    value = !value;
    button.setAttribute("aria-checked", value);
    update(value);
  });
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", value);
  return button;
}
function settings() {
  const options = element("div", "group", "");
  options.append(
    toggle("Liquid Glass", glass, enabled => {
      glass = enabled;
      remember("theme", enabled ? "liquidGlass" : "classic");
      applyTheme();
    }),
    toggle("Compact rows", compact, enabled => {
      compact = enabled;
      remember("compact", enabled);
      void animateLayout(all("#explore li"), () => home.classList.toggle("compact", compact));
    }),
  );
  const info = element("div", "group", "");
  info.append(choice("Photo credits" + icon("next"), () => credits("PHOTOS.md", "Photo credits")),
    choice("Park sources" + icon("next"), () => credits("SOURCES.md", "Park sources")));
  present("Settings", [options, info]);
}
async function credits(file, title) {
  const text = await fetch("/" + file).then(r => r.text());
  if (!sheet.isPresented) return;
  const page = element("div", "credits", "");
  const back = choice(icon("back") + " Settings", settings);
  page.append(back);
  for (const line of text.split("\n")) {
    if (line.startsWith("# ") || !line.trim() || line.startsWith("| ---") || line.startsWith("| Park |")) continue;
    const part = document.createElement(line.startsWith("## ") ? "h3" : "p");
    const content = line.replace(/^## /, "").replace(/^\| | \|$/g, "").replace(" | ", " • ");
    let start = 0;
    for (const match of content.matchAll(/\[([^\]]+)\]\((https:\/\/[^)]+|PHOTOS\.md)\)/g)) {
      const a = document.createElement("a");
      a.textContent = match[1];
      a.href = match[2];
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      part.append(content.slice(start, match.index), a);
      start = match.index + match[0].length;
    }
    part.append(content.slice(start));
    page.append(part);
  }
  present(title, [page]);
  back.focus({ preventScroll: true });
}
$("#settings").onclick = settings;
$("#done").onclick = () => sheet.dismiss();
$(".sort").onclick = () => {
  const group = element("div", "group", "");
  for (const [key, title] of [["name", "Park Name"], ["state", "State"], ["saved", "Saved First"]]) {
    const button = choice(title + (order === key ? icon("check") : ""), () => {
      order = key;
      remember("order", key);
      void sheet.dismiss();
      refreshList("explore");
    });
    button.setAttribute("aria-pressed", order === key);
    group.append(button);
  }
  present("Sort by", [group]);
};
