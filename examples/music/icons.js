import { SymbolImage } from "./dist/index.js";

// Original artwork on a 24-point grid. The containing controls supply their names.
const path = (d, attributes={}) => ({shape:"path",attributes:{d,...attributes}});
const rect = attributes => ({shape:"rect",attributes});
const circle = attributes => ({shape:"circle",attributes});
const solid = {fill:"currentColor",stroke:"none"};
const shapes = {
  tabHome: [path("M1.3 10.47 10.64 2.6q1.36-1.16 2.72 0l9.34 7.87a1.06 1.06 0 0 1-1.36 1.62l-.97-.81v8.45q0 1.97-1.97 1.97h-4.23v-6.04q0-1.03-1.03-1.03h-2.28q-1.03 0-1.03 1.03v6.04H5.6q-1.97 0-1.97-1.97v-8.45l-.97.81a1.06 1.06 0 0 1-1.36-1.62Z",solid)],
  tabNew: [[3,3],[12.85,3],[3,12.85],[12.85,12.85]].map(([x,y]) =>
    rect({...solid,x,y,width:8.15,height:8.15,rx:2.25})),
  tabRadio: [
    circle({...solid,cx:12,cy:11.8,r:2.2}),
    path("M12 13.6v8M9 8.65a4.4 4.4 0 0 0 0 6.3m6-6.3a4.4 4.4 0 0 1 0 6.3M6.7 6.1a7.8 7.8 0 0 0 0 11.4M17.3 6.1a7.8 7.8 0 0 1 0 11.4M4.35 3.65a11.2 11.2 0 0 0 0 16.3m15.3-16.3a11.2 11.2 0 0 1 0 16.3",{"stroke-width":1.72}),
  ],
  tabLibrary: [
    path("M6.54 2.86q.12-1.47 1.72-1.47h7.48q1.6 0 1.72 1.47ZM4.57 5.45q.1-1.63 1.91-1.63h11.04q1.81 0 1.91 1.63Z",solid),
    path("M6.21 6.48h11.58q2.93 0 2.93 2.94v10.11q0 2.94-2.93 2.94H6.21q-2.93 0-2.93-2.94V9.42q0-2.94 2.93-2.94ZM10.07 10.68q0-.72.73-.88l5.01-1.05q.86-.18.86.66v7.28c0 2.45-4.02 2.85-4.02.63 0-1.1.92-1.59 1.92-1.8l.85-.19v-3.91l-4.09.86v5.51c0 2.43-4.03 2.83-4.03.62 0-1.11.92-1.59 1.91-1.81l.86-.18Z",{...solid,"fill-rule":"evenodd"}),
  ],
  tabSearch: [
    circle({cx:10.34,cy:10.34,r:6.92,"stroke-width":2.15}),
    path("m15.44 15.44 5.36 5.36",{"stroke-width":2.86}),
  ],
  wave: [path("M2.5 10v4m4.75-9v14M12 3v18m4.75-13v8m4.75-6v4", {"stroke-width":"3.2"})],
  home: [path("M1.8 11.45 10.6 3.8q1.4-1.24 2.8 0l8.8 7.65M4.5 9.3v9.85q0 1.55 1.55 1.55H9.6V15q0-1.1 1.1-1.1h2.6q1.1 0 1.1 1.1v5.7h3.55q1.55 0 1.55-1.55V9.3")],
  library: [rect({"x":"2.5","y":"3.5","width":"4.5","height":"17","rx":"1.1"}), path("M11 3.5v17"), rect({"x":"16.4","y":"4.1","width":"4.2","height":"16.4","rx":"1","transform":"rotate(-13 18.5 12.3)"})],
  music: [path("M8 6.1q0-1.15 1.1-1.36L19 2.67q1.25-.26 1.25 1v12.5c0 3.9-6.73 4.5-6.73.9 0-1.8 1.4-2.64 3.07-3l1.8-.39V7.11L9.86 8.88v9.32c0 3.92-6.73 4.52-6.73.88 0-1.77 1.4-2.62 3.07-2.97l1.8-.39Z", {"fill":"currentColor","stroke":"none"})],
  heart: [path("M12 20.6C10.2 19.5 2.25 14.2 2.25 8.55c0-5.68 6.95-7.46 9.75-2.65 2.8-4.81 9.75-3.03 9.75 2.65 0 5.65-7.95 10.95-9.75 12.05Z")],
  heartFill: [path("M12 20.6C10.2 19.5 2.25 14.2 2.25 8.55c0-5.68 6.95-7.46 9.75-2.65 2.8-4.81 9.75-3.03 9.75 2.65 0 5.65-7.95 10.95-9.75 12.05Z", {"fill":"currentColor","stroke":"none"})],
  history: [path("M3.25 4.6v5.05H8.3M3.4 9.4A9 9 0 1 1 3.6 15M12 6.9V12l3.5 2.15")],
  plus: [path("M12 5v14M5 12h14")],
  plusCircle: [circle({"cx":"12","cy":"12","r":"9.5"}), path("M7.8 12h8.4M12 7.8v8.4")],
  check: [path("m3.8 12.3 5.35 5.4L20.2 6.2")],
  play: [path("M5.1 4.16q0-2.73 2.39-1.34l13.1 7.82q2.22 1.36 0 2.72l-13.1 7.82Q5.1 22.57 5.1 19.84Z", {"fill":"currentColor","stroke":"none"})],
  pause: [rect({"fill":"currentColor","stroke":"none","x":"4.6","y":"3","width":"5.6","height":"18","rx":"1.55"}), rect({"fill":"currentColor","stroke":"none","x":"13.8","y":"3","width":"5.6","height":"18","rx":"1.55"})],
  next: [path("M1.5 6.1Q1.5 3.94 3.4 5.14L12 10.75V6.1Q12 3.94 13.9 5.14L23 11.08Q24.35 12 23 12.92L13.9 18.86Q12 20.06 12 17.9V13.25L3.4 18.86Q1.5 20.06 1.5 17.9Z", {"fill":"currentColor","stroke":"none"})],
  previous: [path("M1.5 6.1Q1.5 3.94 3.4 5.14L12 10.75V6.1Q12 3.94 13.9 5.14L23 11.08Q24.35 12 23 12.92L13.9 18.86Q12 20.06 12 17.9V13.25L3.4 18.86Q1.5 20.06 1.5 17.9Z", {"transform":"translate(24 0) scale(-1 1)","fill":"currentColor","stroke":"none"})],
  shuffle: [path("M2.3 6H5c2.2 0 3.55 1.05 5.03 3.31M14 14.7C15.5 17 16.85 18 19 18h2.7m-3-3 3 3-3 3M2.3 18H5C12 18 12 6 19 6h2.7m-3-3 3 3-3 3")],
  repeat: [path("M3.1 12V9.7A4.2 4.2 0 0 1 7.3 5.5h12.8M17.1 2.5l3 3-3 3M20.9 12v2.3a4.2 4.2 0 0 1-4.2 4.2H3.9m3 3-3-3 3-3")],
  repeatOne: [path("M3.1 12V9.7A4.2 4.2 0 0 1 7.3 5.5h12.8M17.1 2.5l3 3-3 3M20.9 12v2.3a4.2 4.2 0 0 1-4.2 4.2H3.9m3 3-3-3 3-3M10.55 10.6 12.6 9v6")],
  volume: [path("M3.2 8.45H6l4.5-4.06q1.1-.93 1.1.53v14.16q0 1.46-1.1.53L6 15.55H3.2q-1.2 0-1.2-1.2v-4.7q0-1.2 1.2-1.2Z", {"fill":"currentColor","stroke":"none"}), path("M15.25 8.25a5.6 5.6 0 0 1 0 7.5m3.1-10.6a10 10 0 0 1 0 13.7")],
  mute: [path("M3.2 8.45H6l4.5-4.06q1.1-.93 1.1.53v14.16q0 1.46-1.1.53L6 15.55H3.2q-1.2 0-1.2-1.2v-4.7q0-1.2 1.2-1.2Z", {"fill":"currentColor","stroke":"none"}), path("m15.7 9 6 6m0-6-6 6")],
  lyrics: [path("M6.25 3.5h11.5q4 0 4 4v6q0 4-4 4h-6.3L6.4 21.2v-3.7h-.15q-4 0-4-4v-6q0-4 4-4Z"), path("M7 10q0-2.6 2.1-2.6 2 0 2 2 0 2.5-2.95 4.3l-.8-1.07q1.19-.97 1.42-1.7Q7 10.88 7 10m5.9 0q0-2.6 2.1-2.6 2 0 2 2 0 2.5-2.95 4.3l-.8-1.07q1.19-.97 1.42-1.7-1.77-.05-1.77-.93", {"fill":"currentColor","stroke":"none"})],
  queue: [path("M2.3 3.92q0-1.17 1.04-.58l5.25 3.08q1.04.58 0 1.16l-5.25 3.08q-1.04.59-1.04-.58Z", {"fill":"currentColor","stroke":"none"}), path("M12.8 7h8.3M3 13.5h18.1M3 20h18.1")],
  expand: [path("M13.7 3.6h6.7v6.7m0-6.7-6.8 6.8M3.6 13.7v6.7h6.7m-6.7 0 6.8-6.8")],
  down: [path("m4.6 8.6 7.4 7.3 7.4-7.3")],
  right: [path("m8.6 4.6 7.3 7.4-7.3 7.4")],
  left: [path("m15.4 4.6-7.3 7.4 7.3 7.4")],
  up: [path("m4.6 15.4 7.4-7.3 7.4 7.3")],
  search: [circle({"cx":"10.4","cy":"10.4","r":"7.4"}), path("m16 16 5.25 5.25")],
  close: [path("M5.8 5.8 18.2 18.2M18.2 5.8 5.8 18.2")],
  more: [path("M4.5 12h.01M12 12h.01M19.5 12h.01", {"stroke-width":"3.8"})],
  upload: [path("M12 15V2.8m-4.3 4.3L12 2.8l4.3 4.3M8 10H5q-1.7 0-1.7 1.7v7.7q0 1.7 1.7 1.7h14q1.7 0 1.7-1.7v-7.7Q20.7 10 19 10h-3")],
  list: [path("M8.5 5.4H21M8.5 12H21M8.5 18.6H21"), path("M3.6 5.4h.01M3.6 12h.01M3.6 18.6h.01", {"stroke-width":"2.8"})],
  grid: [rect({"x":"3","y":"3","width":"7.5","height":"7.5","rx":"1.6"}), rect({"x":"3","y":"13.5","width":"7.5","height":"7.5","rx":"1.6"}), rect({"x":"13.5","y":"3","width":"7.5","height":"7.5","rx":"1.6"}), rect({"x":"13.5","y":"13.5","width":"7.5","height":"7.5","rx":"1.6"})],
  playing: [path("M4.5 10v9m5-15v15m5-12v12m5-7v7", {"stroke-width":"2.9"})],
  trash: [path("M3.5 6h17M9 6V4.4q0-1.6 1.6-1.6h2.8Q15 2.8 15 4.4V6M5.4 6l.9 13q.14 2 2.15 2h7.1q2 0 2.15-2l.9-13M10 10l.28 7M14 10l-.28 7")],
};

export function icon(name, size = 22) {
  if (!Object.hasOwn(shapes, name)) throw new TypeError("Unknown music icon");
  return SymbolImage(shapes[name],size);
}
