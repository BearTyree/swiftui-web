import { mountShell, searchText, selectedTab } from "./shell.js";
import {
  backgroundExtensionEffect, attachSafeArea, attachScrollDrag, attachStack,
  Button, Text, Group, Grid, artworkEdge, focusLift, contentTransition, symbolTransition, withAnimation,
} from "./dist/index.js";
import { $, all, art, audio, notify, reduced, reveal, row, tracks } from "./views.js";
import { createTransport } from "./transport.js";
import { attachPlayer } from "./player.js";
import { importTracks } from "./imports.js";
import { icon } from "./icons.js";

mountShell(key => {
  show(key);
  if (key === "search") search.focus();
});
const page = $("#scroller"), rail = $("#rail"), search = $("#search"), results = $("#results");
const compact = matchMedia("(max-width:760px)");
const bundled = tracks.length;
let section = "home";
const mixes = {
  early: {title:"Easy Mornings", ids:[6,4,0,5]},
  late: {title:"After Hours", ids:[3,1,7,2]},
  focus: {title:"Deep Focus", ids:[4,7,5,6]},
};
const destinations = {
  new:["New","tabNew"], radio:["Radio","tabRadio"],
  home:["Home","home"], library:["Library","library"], search:["Search","search"],
  songs:["Songs","music"], favorites:["Favorites","heart"], recent:["Recently Played","history"],
  ...Object.fromEntries(Object.entries(mixes).map(([key,mix])=>[key,[mix.title]])),
};
function read(key) {
  try {
    const ids = JSON.parse(localStorage.getItem("coda." + key));
    return Array.isArray(ids) ? ids.filter(id=>Number.isInteger(id) && tracks[id]) : [];
  } catch { return []; }
}
function save(key,ids) {
  // Object URLs are tab-local. Never persist an imported file or its name.
  try { localStorage.setItem("coda." + key, JSON.stringify([...ids].filter(id=>id<bundled))); }
  catch { /* Browsing with storage blocked still supports session state. */ }
}
const favorites = new Set(read("favorites"));
let recent = read("recent");
const transport = createTransport(audio, tracks, {
  onChange: () => player.render(), onError: notify,
});

const mainTabs = new Set(["home","new","radio","library","search"]);
function navigation(keys) {
  return keys.map(key => {
    const [title,symbol] = destinations[key];
    return Button({class:"navRow", "data-nav":key, action() {
      show(key);
      if (key === "search") search.focus();
    }},
      symbol ? icon(symbol) : artworkEdge(Group({as:"span",class:"art"})), title);
  });
}
const group = title => Text({as:"h3",class:"navGroup",font:"footnote"},title);
const library = () => [...navigation(["songs","favorites","recent"]), group("Playlists"),
  ...navigation(Object.keys(mixes))];
$("#sideNav").append(...navigation(["home","new","radio"]),
  Button({"data-queue":true,class:"navRow"},icon("queue"),"Up Next"),group("Library"),...library());
const recentGrid = Grid({id:"recentGrid",class:"albumGrid"});
const newGrid = Grid({id:"newGrid",class:"albumGrid",hidden:true});
const radioStations = Group({id:"stations",hidden:true});
$("#libraryNav").append(...library(),Text({as:"h2"},"Recently Added"),recentGrid);
results.before(newGrid,radioStations);
for (const thumb of all(".navRow .art")) art(thumb, mixes[thumb.parentElement.dataset.nav].ids[0]);

function makeRelease(track, target = rail, first = false) {
  const tile = art(Group({as:"span",class:"art",cornerRadius:8},
    Group({as:"span",class:"hoverPlay",cornerRadius:18,cornerStyle:"circular"},icon("play",18))),track.id);
  const button = Button({class:"release",cornerRadius:0,"data-song":track.id,"data-track":track.id},
    focusLift(Group({as:"span",class:"sleeve"},artworkEdge(tile))),
    Group({as:"span",class:"trackText"}, Text({as:"strong"},track.title),Text({},track.artist)));
  if (first) target.prepend(button);
  else target.append(button);
}
for (const track of tracks.slice(1)) makeRelease(track);
for (const track of tracks.toReversed()) makeRelease(track,recentGrid);
for (const track of [...tracks.slice(1),tracks[0]]) makeRelease(track,newGrid);
for (const {title,ids} of Object.values(mixes)) {
  const cover = artworkEdge(art(Group({as:"span",class:"art"}),ids[0]));
  const play = Button({class:"station",action:() => transport.playCollection(ids,ids[0])},
    cover, Group({as:"span",class:"trackText"},
      Text({as:"strong"}, title),Text({},ids.map(id=>tracks[id].artist).join(", "))),icon("play",21));
  radioStations.append(play);
}
attachScrollDrag(rail);
$("#picks").replaceChildren(...[7,6,0,3,1,4].map(key=>row(tracks[key])));
attachSafeArea(document.documentElement);
attachStack(results,"LazyVStack",{spacing:0,alignment:"stretch",estimatedRowHeight:67});

const field = $(".search");
function placeSearch() {
  if (compact.matches) $("header .compact").before(field);
  else $("#sideNav").before(field);
}
function updateBackButton() {
  $("#back").hidden = !compact.matches || mainTabs.has(section);
}
placeSearch();
const extension = {leading:$("#sidebar"),trailing:$("#queue"),scrollView:page};
backgroundExtensionEffect($("#hero"),extension);
backgroundExtensionEffect(rail,{...extension,artwork:".release .art",opacity:.22});
function railStatus() {
  $("#earlier").disabled = rail.scrollLeft <= 1;
  $("#later").disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 2;
}
const scrollRail = dir => rail.scrollBy({
  left:dir * (rail.clientWidth * .8), behavior:reduced.matches ? "instant" : "smooth",
});
$("#earlier").onclick = () => scrollRail(-1);
$("#later").onclick = () => scrollRail(1);
rail.addEventListener("scroll",railStatus,{passive:true});
new ResizeObserver(railStatus).observe(rail);
railStatus();

function updateFavorites() {
  for (const b of all("[data-current-fav],[data-fav]")) {
    const index = Number(b.dataset.fav ?? transport.current);
    const set = favorites.has(index);
    b.ariaLabel = (set ? "Unfavorite " : "Favorite ") + tracks[index].title;
    if (b.ariaPressed === String(set)) continue;
    b.ariaPressed = String(set);
    symbolTransition(b.querySelector("span") ?? b, icon(set ? "heartFill" : "heart",b.closest(".song") ? 19 : 22));
  }
}
function playback(active) {
  const id = transport.current;
  for (const node of all("[data-track]")) {
    const selected = active && Number(node.dataset.track) === id;
    node.toggleAttribute("data-playing",selected);
    if (node.matches(".release")) {
      symbolTransition(node.querySelector(".hoverPlay"), icon(selected ? "pause":"play",18));
      node.ariaLabel = (selected ? "Pause " : "Play ") + tracks[node.dataset.track].title;
    }
  }
  updateFavorites();
}
function browse() {
  let keys = mixes[section]?.ids ?? tracks.map(t=>t.id);
  if (section === "search") {
    const q = searchText.wrappedValue.trim().toLocaleLowerCase();
    keys = keys.filter(i => (tracks[i].title + " " + tracks[i].artist).toLocaleLowerCase().includes(q));
  }
  if (section === "recent") keys = recent;
  if (section === "favorites") keys = [...favorites].reverse();
  const content = keys.map(id=>row(tracks[id]));
  if (!keys.length) {
    const empty = Text({as:"p"});
    empty.className = "empty";
    empty.textContent = section === "favorites" ? "Tap a heart to save a song here." :
      section === "recent" ? "Songs you play will appear here." : "No songs found.";
    content.push(empty);
  }
  results.replaceChildren(...content);
  playback(!audio.paused);
}
function show(next) {
  const changed = section !== next;
  section = document.body.dataset.page = next;
  if (next !== "search") searchText.wrappedValue = "";
  selectedTab.wrappedValue = mainTabs.has(next) ? next : "library";
  for (const button of all(".navRow[data-nav]")) {
    const selected = button.dataset.nav === next;
    if (selected) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  }
  $("#home").hidden = next !== "home";
  $("#browse").hidden = next === "home";
  $("#libraryNav").hidden = next !== "library";
  newGrid.hidden = next !== "new";
  radioStations.hidden = next !== "radio";
  results.hidden = ["library","new","radio","home"].includes(next);
  updateBackButton();
  if (changed) contentTransition($("#heading"),destinations[next][0],{type:"slide"});
  page.scrollTop = 0;
  if (!results.hidden) browse();
  if (changed) reveal(next === "home" ? $("#home") : $("#browse"));
}
const player = attachPlayer(transport,playback);
show("home");
audio.addEventListener("playing", () => {
  recent = [transport.current,...recent.filter(id=>id!==transport.current)];
  save("recent",recent);
  if (section === "recent") withAnimation(results,browse);
});
$("#back").onclick = () => show("library");
$("#featuredPlay").onclick = () => transport.current === 0 ? transport.toggle() : transport.select(0);
searchText.onChange(value => {
  if (value || section === "search") show(value || compact.matches ? "search" : "home");
});
search.onkeydown = event => {
  if (event.key === "Escape") {
    event.preventDefault();
    search.blur();
    show("home");
  }
};
// Switching column layouts is not a navigation event. Keep the scroll
// position, focused row and current results intact across the breakpoint.
compact.onchange = () => { placeSearch(); updateBackButton(); };

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const {song, fav} = button.dataset;
  if (song !== undefined && !button.closest("#queue")) {
    const id = Number(song);
    if (mixes[section]) {
      // Preserve the order shown in the mix even if it differs from the library.
      transport.playCollection(mixes[section].ids,id);
    } else if (transport.current === id) transport.toggle();
    else transport.select(id);
  }
  if (fav !== undefined || button.hasAttribute("data-current-fav")) {
    const id = Number(fav ?? transport.current);
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    save("favorites",favorites);
    if (section === "favorites") withAnimation(results,browse);
    updateFavorites();
  }
  if (button.hasAttribute("data-import")) $("#files").click();
});
let importing = Promise.resolve();
$("#files").onchange = event => {
  const selection = Array.from(event.target.files);
  event.target.value = "";
  if (!selection.length) return;
  importing = importing.then(async () => {
    const added = await importTracks(selection,tracks.length);
    if (!added.length) return notify("Choose a playable audio file. You can include a matching .lrc file.");
    for (const track of added) {
      tracks.push(track);
      makeRelease(track,recentGrid,true);
      transport.add(track);
    }
    show("songs");
    results.lastElementChild?.scrollIntoView({block:"nearest"});
    notify(added.length === 1 ? "Added one song for this session." : `Added ${added.length} songs for this session.`);
  }).catch(() => notify("Couldn’t read the selected files."));
};
window.addEventListener("pagehide", e => {
  if (!e.persisted) for (const track of tracks.slice(bundled)) URL.revokeObjectURL(track.url);
});
document.addEventListener("keydown", e => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing ||
      e.target.matches("input,textarea,[contenteditable]") || (compact.matches && $("#queue").open)) return;
  if (e.key === "/" && !$("#player").open) {
    e.preventDefault();
    show("search");
    search.focus();
  } else if (e.code === "Space" && !e.target.closest("button")) {
    e.preventDefault();
    if (!e.repeat) transport.toggle();
  } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    if (e.target.closest("#lines")) return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    if (e.shiftKey) transport.seek(audio.currentTime + dir*10);
    else if (!e.repeat) player.step(dir);
  }
});
