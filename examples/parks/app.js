import {
  Button, FullScreenCover, Group, HStack, Image, Label, List, ScrollView, Section, State,
  Tab, TabBar, Text, TextField, Toolbar, VStack, animateLayout, attachNavigationStack,
  attachScrollDrag, attachSheet, attachTabView, glassEffect, mountView, observeEnvironment,
  scrollEdgeEffect, symbolTransition,
} from "./dist/index.js";
import { icon } from "./icons.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const photosPath = new URL("./photos/", document.baseURI).pathname;
const sample = await fetch("./parks.json").then(response => response.json()).catch(() => []);
const byID = new Map(sample.map(park => [park.id, park]));
const photos = sample.slice(0, 3);
const titleOrder = (a, b) => a.name.localeCompare(b.name);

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

function image(park, index, priority = "auto") {
  const file = park.id + (index === undefined ? "" : "-" + index);
  return Image({ draggable: "false", alt: "", src: photosPath + file + ".jpg", fetchpriority: priority });
}
function roundButton(symbol, label, props) {
  return glassEffect(Button({
    class: "round", cornerStyle: "circular", "aria-label": label, pressedScale: .89, ...props,
  }, icon(symbol)), { artwork: false });
}
function saveButton(park) {
  return roundButton(saved.has(park.id) ? "saved" : "bookmark", "Save " + park.name, {
    "data-save": park.id, "aria-pressed": saved.has(park.id), action: () => toggleSaved(park.id),
  });
}
function toggleSaved(id) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  remember("saved", [...saved].join(","));
  for (const item of document.querySelectorAll("[data-save]")) {
    if (item.dataset.save !== id) continue;
    item.setAttribute("aria-pressed", saved.has(id));
    void symbolTransition(item, icon(saved.has(id) ? "saved" : "bookmark"));
  }
  refreshList("saved");
  if (order === "saved") refreshList("explore");
}

function featured(park, index) {
  const card = Group({ class: "feature" },
    Button({
      class: "photo", cornerRadius: 24, pressedScale: .985, "aria-label": "Open " + park.name,
      action: () => go(park, undefined, card),
    }, image(park, undefined, index === 0 ? "high" : "auto"),
    VStack({ as: "span", class: "caption", alignment: "leading", spacing: 4 },
      Text({ as: "b" }, park.name), Text({ class: "state" }, park.state))),
    saveButton(park));
  return card;
}
const slides = ScrollView({ id: "slides" }, ...photos.map(featured));
const dots = HStack({ id: "dots", role: "group", "aria-label": "Choose featured park" },
  ...photos.map((park, i) => Button({
    "aria-label": "Show " + park.name,
    action: () => slides.scrollTo({ left: step() * i, behavior: reduce.matches ? "instant" : "smooth" }),
  })));
const query = new State("");
const search = TextField({
  type: "search", autocomplete: "off", "aria-label": "Search parks, states and places",
  placeholder: "Parks, states and places",
}, query.projectedValue);

function tab(id, title, symbol, ...content) {
  const button = Tab(title, id, icon(symbol));
  button.dataset.tab = id;
  const list = List({ as: "ul", class: "list" });
  const panel = ScrollView({ as: "section", class: "tab", id, "aria-labelledby": id + "-title" },
    HStack({ as: "header" }, Text({ as: "h1", id: id + "-title" }, title),
      id === "explore" && roundButton("settings", "Settings", {
        id: "settings", "aria-haspopup": "dialog", action: settings,
      })),
    ...content, list);
  return { button, panel, list };
}
const tabs = [
  tab("explore", "Explore", "binoculars",
    sample.length ? Section({ id: "featured", "aria-label": "Featured parks", "aria-roledescription": "carousel" },
      slides, dots) : Group({ class: "empty", role: "alert" },
      Text({ as: "h2" }, "Parks couldn’t load"),
      Button({ action: () => location.reload() }, "Try again")),
    sample.length > 0 && HStack({ class: "section-head" },
      Text({ as: "h2" }, "All Parks"),
      Button({ class: "sort", "aria-label": "Sort parks", "aria-haspopup": "dialog", action: sortParks }, icon("sort")))),
  tab("saved", "Saved", "bookmark",
    Group({ class: "empty" }, icon("bookmark"), Text({ as: "h2" }, "No saved parks"),
      Text({ as: "p" }, "Tap the bookmark on a park to keep it here."),
      Button({ id: "discover", action: () => tabView.select(0) }, "Explore parks"))),
  tab("search", "Search", "search",
    Label({ class: "field" }, icon("search"), search),
    Group({ class: "empty", hidden: true }, icon("search"), Text({ as: "h2" }, "No parks found"),
      Text({ as: "p" }, "Try a different park, state or landmark."))),
];
const indicator = Group({ as: "span", id: "indicator" });
const home = Group({ class: compact ? "page compact" : "page", id: "home" },
  ...tabs.map(tab => tab.panel),
  TabBar({ "aria-label": "Main", glass: { artwork: false } }, indicator, ...tabs.map(tab => tab.button)));
const root = Group({ as: "main", id: "stack", "aria-label": "Parks" }, home);

const choices = Group({ id: "choices" });
const heading = Text({ as: "h2", id: "sheet-title" });
const handle = Group({ class: "handle" });
const backdrop = Group({ class: "backdrop" });
const panel = ScrollView({ as: "section", class: "panel" },
  handle, HStack({ class: "sheet-head" }, heading,
    Button({ id: "done", class: "round", "aria-label": "Done", autofocus: true,
      action: () => sheet.dismiss() }, icon("check"))), choices);
const dialog = FullScreenCover({ class: "sheet", "aria-labelledby": heading.id }, backdrop, panel);

mountView(document.body, root, dialog);
const sheet = attachSheet(dialog, { panel, handle, backdrop });
const tabView = attachTabView({
  tabs, indicator,
  onSelect(index, repeated) {
    const { panel } = tabs[index];
    if (repeated) panel.scrollTo({ top: 0, behavior: reduce.matches ? "instant" : "smooth" });
    if (panel.id === "search") search.focus({ preventScroll: true });
  },
});

function step() {
  return slides.children[1].offsetLeft - slides.children[0].offsetLeft;
}
function updateDots() {
  const index = Math.round(slides.scrollLeft / step());
  [...dots.children].forEach((dot, i) => {
    if (i === index) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
}
if (photos.length > 1) {
  attachScrollDrag(slides);
  slides.addEventListener("scroll", updateDots, { passive: true });
  updateDots();
} else dots.hidden = true;

// Preserve row identity across sorting and filtering so their frames can move.
const rows = new Map();
function rowFor(tab, park) {
  const key = tab + park.id;
  if (!rows.has(key)) {
    const row = Group({ as: "li" },
      Button({ class: "row", pressedScale: .975, action: () => go(park) }, image(park),
        VStack({ as: "span", class: "row-text", alignment: "leading", spacing: 3 },
          Text({ as: "b" }, park.name), Text({ as: "small" }, park.state)),
        icon("next")));
    rows.set(key, row);
  }
  return rows.get(key);
}
function refreshList(tab) {
  const { panel, list } = tabs.find(item => item.panel.id === tab);
  const filter = tab === "search" ? query.wrappedValue.trim().toLowerCase() : "";
  const parks = sample.filter(p => {
    if (tab === "saved" && !saved.has(p.id)) return false;
    return !filter || [p.name, p.state, ...p.places.map(place => place.name)]
      .some(s => s.toLowerCase().includes(filter));
  });
  parks.sort((a, b) => {
    if (tab === "explore" && order === "state") return a.state.localeCompare(b.state) || titleOrder(a, b);
    if (tab === "explore" && order === "saved") return Number(saved.has(b.id)) - Number(saved.has(a.id)) || titleOrder(a, b);
    return titleOrder(a, b);
  });
  const next = parks.map(p => rowFor(tab, p));
  const update = () => {
    list.replaceChildren(...next);
    const empty = panel.querySelector(".empty");
    if (empty) empty.hidden = !!next.length;
  };
  if (panel.hidden || home.inert) update();
  else void animateLayout(list.children, update);
}
for (const tab of tabs) refreshList(tab.panel.id);
query.onChange(() => refreshList("search"));

// A page remains mounted under the next one, retaining scroll and focus state.
let awaitingBack = false;
let pendingOpen;
function back() {
  if (awaitingBack) return;
  awaitingBack = true;
  history.back();
}
const stack = attachNavigationStack(root, home, {
  onPop(page, reason) {
    if (reason === "gesture") back();
  },
});
function show(park, index, source) {
  const place = park.places[index];
  const name = place?.name ?? park.name;
  const links = place
    ? [Button({ class: "link", "data-return": true, action: back }, icon("back"), "Back to " + park.name)]
    : [Text({ as: "h2" }, "Places to see"), ...park.places.map((p, i) =>
        Button({ class: "link", "data-place": i, action: () => go(park, i) }, image(park, i), p.name, icon("next")))];
  const backButton = roundButton("back", "Back", { class: "round back", action: back });
  const coverHeight = root.clientWidth / (place ? 1.13 : 1.48);
  const toolbar = scrollEdgeEffect(Toolbar({ class: "toolbar", glass: false },
    backButton, Text({ as: "strong", "aria-hidden": true }, name), saveButton(park)),
    { start: coverHeight - 22, end: coverHeight + 4 });
  const page = Group({ as: "article", class: place ? "page place" : "page detail", "aria-label": name },
    ScrollView({ class: "scroll", "data-navigation-scroll": true },
      toolbar,
      Group({ class: "cover" }, image(park, index)),
      Group({ class: "story" },
        Text({ as: "h1" }, name), Text({ class: "state" }, place ? park.name + " National Park" : park.state),
        Text({ as: "p" }, (place ?? park).description), ...links)));
  void stack.push(page, { focus: backButton, source, sourceRadius: 24 });
}
function go(park, index, source) {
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
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !dialog.open && stack.depth > 1 && !e.repeat) back();
});

// Settings and sorting share one draggable presentation.
let presentation = 0;
function present(title, ...content) {
  presentation++;
  heading.textContent = title;
  choices.replaceChildren(...content);
  panel.scrollTop = 0;
  void sheet.present();
}
function toggle(label, enabled, update) {
  const check = icon("check");
  check.toggleAttribute("hidden", !enabled);
  const button = Button({
    class: "choice", role: "switch", "aria-checked": enabled,
    action() {
      enabled = !enabled;
      button.setAttribute("aria-checked", enabled);
      check.toggleAttribute("hidden", !enabled);
      update(enabled);
    },
  }, label, check);
  return button;
}
function settings() {
  const options = List({ class: "group" },
    toggle("Liquid Glass", glass, enabled => {
      glass = enabled;
      remember("theme", enabled ? "liquidGlass" : "classic");
      applyTheme();
    }),
    toggle("Compact rows", compact, enabled => {
      compact = enabled;
      remember("compact", enabled);
      void animateLayout(document.querySelectorAll("#explore li"), () => home.classList.toggle("compact", compact));
    }));
  const info = List({ class: "group" },
    ...[["PHOTOS.md", "Photo credits"], ["SOURCES.md", "Park sources"]].map(([file, title]) =>
      Button({ class: "choice", action: () => credits(file, title) }, title, icon("next"))));
  present("Settings", options, info);
}
async function credits(file, title) {
  const current = presentation;
  const text = await fetch("./" + file).then(r => r.ok ? r.text() : null).catch(() => null);
  if (!sheet.isPresented || current !== presentation) return;
  const back = Button({ class: "choice", action: settings }, icon("back"), "Settings");
  const page = Group({ class: "credits" }, back);
  for (const line of (text ?? "Couldn’t load the credits. Go back to Settings and try again.").split("\n")) {
    if (line.startsWith("# ") || !line.trim() || line.startsWith("| ---") || line.startsWith("| Park |")) continue;
    const part = Text({ as: line.startsWith("## ") ? "h3" : "p" });
    const content = line.replace(/^## /, "").replace(/^\| | \|$/g, "").replace(" | ", " • ");
    let start = 0;
    for (const match of content.matchAll(/\[([^\]]+)\]\((https:\/\/[^)]+|PHOTOS\.md)\)/g)) {
      part.append(content.slice(start, match.index),
        Text({ as: "a", href: match[2], target: "_blank", rel: "noopener noreferrer" }, match[1]));
      start = match.index + match[0].length;
    }
    part.append(content.slice(start));
    page.append(part);
  }
  present(title, page);
  back.focus({ preventScroll: true });
}
function sortParks() {
  const group = List({ class: "group" });
  for (const [key, title] of [["name", "Park Name"], ["state", "State"], ["saved", "Saved First"]]) {
    group.append(Button({
      class: "choice", "aria-pressed": order === key,
      action() {
        order = key;
        remember("order", key);
        void sheet.dismiss();
        refreshList("explore");
      },
    }, title, order === key && icon("check")));
  }
  present("Sort by", group);
}
