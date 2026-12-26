import { artworkEdge, Button, Group, HStack, Text } from "./dist/index.js";
export { appear as reveal } from "./dist/index.js";
import { icon } from "./icons.js";
import { lyrics } from "./lyrics.js";

export const $ = selector => document.querySelector(selector);
export const all = selector => document.querySelectorAll(selector);
export const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const audio = $("#audio");
export const tracks = [
  ["Low Tide", "Lyra Vale", 70], ["Velvet Hour", "Leni Park", 76],
  ["Polaroid Sun", "Soft Index", 84], ["Third Rail", "Kite Theory", 80],
  ["Still Life", "Margot Bell", 76], ["Canal Street", "Leif Lane", 68],
  ["June Orchard", "Wren August", 84], ["All the Satellites", "Satellites Club", 86],
].map(([title, artist, duration], id) => ({
  id, title, artist, duration, url: `./assets/${id}.mp3`, lyrics: id === 0 ? lyrics : [],
}));

export function art(node, id) {
  node.classList.remove("coast", "file", "record");
  node.classList.add(id === 0 ? "coast" : id >= 8 ? "file" : "record");
  if (id > 0 && id < 8) {
    const pos = ["0.25%", "50%", "99.75%"];
    node.style.setProperty("--x", pos[(id - 1) % 3]);
    node.style.setProperty("--y", pos[Math.floor((id - 1) / 3)]);
  }
  return node;
}

export function timecode(time) {
  const seconds = Math.max(0, Math.floor(time));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function row(track, queue = false) {
  const { id, title, artist, duration } = track;
  const play = Button({ "data-song":id },
    artworkEdge(art(Group({ as:"span", class:"art" }), id)),
    Group({ as:"span", class:"trackText" }, Text({ as:"strong" }, title), Text({}, artist)),
    Group({ as:"span", class:"badge" }, icon("playing",16)),
  );
  const controls = queue ? [
    Button({ "data-move":-1, "aria-label":"Move " + title + " up" }, icon("up")),
    Button({ "data-move":1, "aria-label":"Move " + title + " down" }, icon("down")),
  ] : [
    Text({ as:"time" }, timecode(duration)),
    Button({ "data-fav":id, "aria-label":"Favorite " + title }),
  ];
  return HStack({ class:"song", animationId:id, "data-track":id }, play, ...controls);
}

let notice;
export function notify(message) {
  const toast = $("#toast");
  toast.hidden = false;
  toast.textContent = message;
  if (toast.showPopover) {
    toast.popover = "manual";
    toast.showPopover();
  }
  clearTimeout(notice);
  notice = setTimeout(() => {
    toast.hidePopover?.();
    toast.hidden = true;
  }, 3200);
}
