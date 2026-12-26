import { fullExtent } from "./corner-curve.js";
import { unevenRoundedRectangle, type RectangleCornerRadii, type RoundedCornerStyle } from "./geometry.js";
import { cssRadius } from "./matched-corners.js";
import { fitCornerRadii } from "./rectangle-path.js";

/** Resolve physical CSS corners against the short side, including the
 * calc() values a browser produces between lengths and percentages. */
export function glassRadii(css: readonly [string,string,string,string], width:number, height:number) {
  const short = Math.min(width,height);
  function resolve(value:string) {
    const mix = /^calc\(([-.\d]+)% ([+-]) ([.\d]+)px\)/.exec(value);
    if (mix) return Math.max(0, Number(mix[1]) * short / 100 + Number(mix[2]! + mix[3]!));
    // One isotropic radius per corner. Use the first component of CSS
    // elliptical pairs without interpreting the second component's unit.
    const separator = value.indexOf(" ");
    return cssRadius(separator < 0 ? value : value.slice(0,separator),short);
  }
  const tl = resolve(css[0]), tr = resolve(css[1]), br = resolve(css[2]), bl = resolve(css[3]);
  if (tl === tr && tl === br && tl === bl) return tl;
  const fitted = fitCornerRadii(width,height,{topLeading:tl,topTrailing:tr,bottomTrailing:br,bottomLeading:bl});
  // Oversized CSS radii can still resolve to an ordinary capsule or circle.
  return fitted.topTrailing === fitted.topLeading && fitted.bottomLeading === fitted.topLeading &&
    fitted.bottomTrailing === fitted.topLeading ? fitted.topLeading : fitted;
}

/** The frosted background, refracted image and rim share this local box.
 * Only the decoration is clipped. Keep the host's focus ring, drop shadow,
 * popovers and hit area outside that clip. */
export function drawGlassContour(
  surface: HTMLElement, width: number, height: number, radius?: number | RectangleCornerRadii,
  cornerStyle?: RoundedCornerStyle, rim = true,
) {
  const limit = Math.min(width, height) / 2;
  const r = typeof radius === "number" ? Math.min(radius,limit) : limit;
  const uneven = typeof radius === "object";
  const cornerRadii = uneven ? radius : {topLeading:r,topTrailing:r,bottomTrailing:r,bottomLeading:r};
  // A square glass button is a circle. An explicit continuous style
  // lets a caller request a rounded square even at maximum radius.
  const style = cornerStyle ?? (!uneven && width === height && r === limit ? "circular" : "continuous");
  const shape = { width, height, cornerRadii, style };
  const outer = unevenRoundedRectangle(shape);
  surface.style.clipPath = outer.clipPath;
  if (rim) {
    // Clip the outer edge just once, on the parent. Punch a smaller
    // contour out of a full-size gradient to form the inner glint.
    const inner = unevenRoundedRectangle({ ...shape, inset: Math.min(.75,limit) }).svgPath;
    // The glint fades as the long edge turns into the shoulder. Scale
    // its falloff with the actual cubic extent, including narrow controls.
    const {topLeading:tl,topTrailing:tr,bottomTrailing:br,bottomLeading:bl} = cornerRadii;
    surface.style.setProperty("--ui-glass-shoulders", `${tl}px ${tr}px ${br}px ${bl}px`);
    const max = Math.max(width,height) / 2;
    const left = Math.min(max,Math.max(tl,width > height ? bl : tr) * fullExtent);
    const right = Math.min(max,Math.max(br,width > height ? tr : bl) * fullExtent);
    const falloff = Math.min(1, (Math.max(width,height) / Math.min(width,height) - 1) * 2);
    if (style === "continuous" && (left || right) && falloff) {
      const dim = `rgb(0 0 0 / ${1 - .4 * falloff})`;
      surface.style.setProperty("--ui-edge-light",
        `linear-gradient(to ${width > height ? "right" : "bottom"},#000 ${left*.25}px,${dim} ${left*.7}px,#000 ${left}px,` +
        `#000 calc(100% - ${right}px),${dim} calc(100% - ${right*.7}px),#000 calc(100% - ${right*.25}px))`);
    } else surface.style.setProperty("--ui-edge-light","none");
    surface.style.setProperty("--ui-glass-rim", `path(evenodd, "M0 0H${width}V${height}H0Z${inner}")`);
  }
  return uneven ? outer.svgPath : "";
}

/** Direct artwork bindings have no encompassing paint layer. */
export function attachGlassContour(
  surface: HTMLElement, radius?: number, cornerStyle?: RoundedCornerStyle, rim = true,
) {
  let lastWidth = 0, lastHeight = 0, lastRadius: number | undefined;
  function draw(width: number, height: number) {
    if (!width || !height || (width === lastWidth && height === lastHeight && radius === lastRadius)) return;
    lastWidth = width;
    lastHeight = height;
    lastRadius = radius;
    drawGlassContour(surface,width,height,radius,cornerStyle,rim);
  }
  const view = surface.ownerDocument.defaultView!;
  const observer = view.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (!entry) return;
    // The paint layer has no border or padding. contentRect is physical,
    // fractional and local, even under a scale or vertical writing mode.
    draw(entry.contentRect.width, entry.contentRect.height);
  });
  observer?.observe(surface);
  function refresh(next?: number) {
    if (next === undefined) return draw(surface.offsetWidth,surface.offsetHeight);
    radius = next;
    draw(lastWidth,lastHeight);
  }
  refresh();
  return { refresh, dispose() { observer?.disconnect(); } };
}
