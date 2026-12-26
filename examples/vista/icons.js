import { SymbolImage } from "./dist/index.js";

const path = (d, attributes = {}) => ({ shape: "path", attributes: { d, ...attributes } });
const circle = (cx, cy, r, attributes = {}) => ({ shape: "circle", attributes: { cx, cy, r, ...attributes } });
const symbols = {
  compass: [
    circle(12, 12, 9.4),
    path("m7.6 16.4 2.3-6.5 6.5-2.3-2.3 6.5z"),
    path("m10 10 6-2-2 6z", { fill: "currentColor" }),
  ],
  grid: [[3, 3], [14, 3], [3, 14], [14, 14]].map(([x, y]) => ({
    shape: "rect", attributes: { x, y, width: 7, height: 7, rx: 1.7 },
  })),
  heart: [path("M12 20.5C10.1 19.2 2.3 14 2.3 8.6a5.25 5.25 0 0 1 9.7-2.8 5.25 5.25 0 0 1 9.7 2.8c0 5.4-7.8 10.6-9.7 11.9Z")],
  search: [circle(10.5, 10.5, 7.5), path("m16 16 5 5")],
  expand: [path("M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5")],
  compress: [path("M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5")],
  info: [
    circle(12, 12, 9.25),
    path("M11 11.2h1.2v5.3m-1.4 0h2.8"),
    circle(12, 7.6, 1.18, { fill: "currentColor", stroke: "none" }),
  ],
  left: [path("M14.7 4.5 7.2 12l7.5 7.5")],
  right: [path("m9.3 4.5 7.5 7.5-7.5 7.5")],
  close: [path("m6 6 12 12M18 6 6 18")],
};

export const symbol = name => SymbolImage(symbols[name]);
