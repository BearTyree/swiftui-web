import { SymbolImage } from "./dist/index.js";

const path = (d, fill = "none") => ({ shape: "path", attributes: { d, fill } });
const circle = (cx, cy, r) => ({ shape: "circle", attributes: { cx, cy, r } });
const bookmark = "M6 4.6Q6 3 7.7 3h8.6Q18 3 18 4.6v16.1L12 16l-6 4.7Z";
const paths = {
  settings: [path("M3 5h4m4 0h10M3 12h10m4 0h4M3 19h6m4 0h8"), circle(9,5,2), circle(15,12,2), circle(11,19,2)],
  sort: [path("M7 20V4L2.8 8.2M7 4l4.2 4.2M17 4v16l-4.2-4.2M17 20l4.2-4.2")],
  bookmark: [path(bookmark)],
  saved: [path(bookmark, "currentColor")],
  binoculars: [circle(6.25,15.75,4.25), circle(17.75,15.75,4.25),
    path("m2.3 14.2 3.1-8.5Q6 4 8.2 4t2.2 1.7l.1 10m3 0 .1-10Q13.6 4 15.8 4T18.6 5.7l3.1 8.5M10.5 8h3m-3 5h3")],
  search: [circle(10.6,10.6,7.5), path("m16.1 16.1 5 5")],
  back: [path("M15.5 4 7.5 12l8 8")],
  next: [path("m9 5 7 7-7 7")],
  check: [path("m4.5 12.5 5 5L20 6.5")],
};

export function icon(name) {
  return SymbolImage(paths[name], 24);
}
