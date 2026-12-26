import { cornerCubics, fullExtent } from "./corner-curve.js";

// A native range track is a pseudo-element. CSS shape() resolves the end
// caps against its own box, so a change of width needs no JS measurement.
const height = "var(--ui-slider-track-height,4px)";
const shoulder = `calc(${height} * ${fullExtent / 2})`;
function capsule() {
  const quarter = cornerCubics(1, fullExtent, false);
  const path: string[] = [];
  for (const [right, bottom] of [[false,false],[true,false],[true,true],[false,true]]) {
    const point = (y:number, x:number) => {
      const inset = `${height} * ${x / 2}`;
      return `calc(${right ? "100% - " : ""}${inset}) ${(bottom ? 100 - y*50 : y*50)}%`;
    };
    const reverse = right !== bottom;
    for (const [i, [a,b,c,d,e,f,g,h]] of (reverse ? [...quarter].reverse() : quarter).entries()) {
      if (!i) path.push((path.length ? "line to " : "from ") + (reverse ? point(g,h) : point(a,b)));
      const end = reverse ? point(a,b) : point(g,h);
      const handles = reverse ? [point(e,f), point(c,d)] : [point(c,d), point(e,f)];
      path.push(`curve to ${end} with ${handles.join(" / ")}`);
    }
  }
  return path.join(",") + ",close";
}

const track = capsule();
// In WebKit and Blink the thumb lives inside the track's clip. Leave the
// whole central strip open vertically and allow for the 1.2x thumb at
// both endpoints. Firefox paints the thumb independently above its rail.
const thumbRoom = `move to ${shoulder} -12px,hline to calc(100% - ${shoulder}),
  vline to calc(100% + 12px),hline to ${shoulder},close`;
const rail = `height:${height}; border-radius:999px;
  --ui-slider-inset:6px;
  --ui-slider-stop:calc(var(--ui-slider-inset) + (100% - 2 * var(--ui-slider-inset)) * var(--ui-slider-progress,.5));
  background:linear-gradient(to right,var(--fill,currentColor) var(--ui-slider-stop),var(--track,#88889949) var(--ui-slider-stop))`;
export const sliderCSS = `
:where([data-view="Slider"]) {
  appearance:none; -webkit-appearance:none; background:transparent; width:100%;
  min-width:0; height:28px; cursor:pointer; border-radius:15px; padding:0; touch-action:none;
}
:where([data-view="Slider"])::-webkit-slider-runnable-track { ${rail} }
:where([data-view="Slider"])::-moz-range-track { ${rail} }
:where([data-view="Slider"])::-webkit-slider-thumb {
  appearance:none; -webkit-appearance:none; width:12px; height:12px;
  margin-top:calc(${height} / 2 - 6px); background:var(--fill,currentColor); border-radius:50%;
  transition:transform .16s; transform:scale(.7)
}
:where([data-view="Slider"])::-moz-range-thumb {
  width:12px; height:12px; border:0; background:var(--fill,currentColor); border-radius:50%; transform:translateZ(0)
}
:where([data-view="Slider"]:is(:hover,:focus-visible,:active))::-webkit-slider-thumb { transform:scale(1.2) }
/* Keep the native hit area and the track's fill stop fixed while revealing the thumb. */
:where([data-ui-slider-thumb="onInteraction"]:not(:hover,:focus-visible,:active))::-webkit-slider-thumb { opacity:0 }
:where([data-ui-slider-thumb="onInteraction"]:not(:hover,:focus-visible,:active))::-moz-range-thumb { opacity:0 }
@supports (clip-path:shape(from 0 0,line to 0 1px,close)) {
  :where([data-view="Slider"])::-webkit-slider-runnable-track {
    --ui-slider-inset:calc(${shoulder} + 7.2px);
    border-radius:0; box-sizing:border-box; padding-inline:calc(var(--ui-slider-inset) - 6px);
    clip-path:shape(${track},${thumbRoom})
  }
  :where([data-view="Slider"])::-moz-range-track {
    border-radius:0; clip-path:shape(${track})
  }
}
`;
