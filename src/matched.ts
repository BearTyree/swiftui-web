import type { RectangleCornerRadii } from "./geometry.js";
import { automaticCornerRefresh, cornerLayerOf, cornerRadiiOf, exteriorGap } from "./matched-corners.js";
import { rectanglePath } from "./rectangle-path.js";
import { transitionPath } from "./transition-clip.js";

/** Omitted radii follow the views' attached shapes or computed CSS.
 * Explicit overrides are in visible CSS pixels. */
export interface MatchedGeometryOptions {
  readonly sourceRadius?: number;
  readonly radius?: number;
  readonly initialProgress?: number;
}

export interface MatchedGeometryBinding {
  readonly progress: number;
  /** 0 matches the source, 1 restores the destination's layout position. */
  set(progress: number): void;
  /** Remeasure both boxes after layout, scrolling or showing a hidden view. */
  refresh(): void;
  /** Restore the original inline styles and release this destination. */
  dispose(): void;
}

const owners = new WeakSet<HTMLElement>();
const corners = ["border-top-left-radius", "border-top-right-radius",
  "border-bottom-right-radius", "border-bottom-left-radius"];

function finite(value: number) {
  if (!Number.isFinite(value)) throw new RangeError("Matched geometry requires finite values");
  return value;
}

// Subtract only the strip between the CSS paint boundary and the G²
// silhouette so shadows and focus indicators survive the gesture.
function exteriorClip(path: string, w: number, h: number, boundary: string) {
  const outside = `M-256 -256H${w + 256}V${h + 256}H-256Z`;
  return `path(evenodd, "${outside}${boundary}${path}")`;
}

function uniformBoundary(w:number, h:number, rx:number, ry:number, dx:number, dy:number) {
  const arc = `A${rx + dx} ${ry + dy} 0 0 1 `;
  return `M${rx} ${-dy}H${w-rx}${arc}${w+dx} ${ry}V${h-ry}${arc}${w-rx} ${h+dy}` +
    `H${rx}${arc}${-dx} ${h-ry}V${ry}${arc}${rx} ${-dy}Z`;
}

function cornerFrame(
  w: number, h: number, sx: number, sy: number, t: number,
  from: number | RectangleCornerRadii, to: number | RectangleCornerRadii, gap: number | undefined,
) {
  // Solve in visible space. With different scale factors, drawing a G²
  // corner directly in the local box would stretch its shoulders.
  if (typeof from === "number" && typeof to === "number") {
    const r = Math.max(0, Math.min(to + t * (from - to), w * sx / 2, h * sy / 2));
    const path = transitionPath(w, h, r, sx, sy);
    const radius = sx === sy ? `${r / sx}px` : `${r / sx}px / ${r / sy}px`;
    const clip = gap !== undefined ? exteriorClip(path, w, h, uniformBoundary(w, h, r / sx, r / sy, gap / sx, gap / sy)) : `path("${path}")`;
    return { radius, clip };
  }
  function mix(key: keyof RectangleCornerRadii) {
    const a = typeof from === "number" ? from : from[key];
    const b = typeof to === "number" ? to : to[key];
    return Math.max(0, b + t * (a - b));
  }
  const options = {
    width: w * sx, height: h * sy,
    cornerRadii: { topLeading: mix("topLeading"), topTrailing: mix("topTrailing"),
      bottomTrailing: mix("bottomTrailing"), bottomLeading: mix("bottomLeading") },
  };
  const shape = rectanglePath(options, sx, sy);
  const { topLeading: tl, topTrailing: tr, bottomTrailing: br, bottomLeading: bl } = shape.cornerRadii;
  const axis = (s: number) => `${tl / s}px ${tr / s}px ${br / s}px ${bl / s}px`;
  const radius = sx === sy ? axis(sx) : `${axis(sx)} / ${axis(sy)}`;
  const clip = gap !== undefined ? exteriorClip(shape.svgPath, w, h,
    rectanglePath({ ...options, style: "circular", inset:-gap }, sx, sy).svgPath) : shape.clipPath;
  return { radius, clip };
}

/**
 * Match a destination layer to a source in the same viewport. Keep both in
 * layout. The caller controls visibility and drives set() from a gesture or
 * interactiveTransition. No layout reads during a drag. Hidden or detached
 * endpoints fall back to the destination until the next refresh.
 *
 * Use a dedicated HTML layer with no other transforms, CSS transitions or
 * scaled/rotated ancestors. The effect draws the continuous outline on the
 * destination's existing shape layer, or on the destination itself.
 */
export function matchedGeometryEffect(
  element: HTMLElement, source: Element, options: MatchedGeometryOptions = {},
): MatchedGeometryBinding {
  if (element.ownerDocument !== source.ownerDocument || element.contains(source)) {
    throw new TypeError("Use a separate source in the same document");
  }
  if (owners.has(element)) throw new Error("Destination already has a matched geometry effect");
  const { sourceRadius, radius } = options;
  if (finite(sourceRadius ?? 0) < 0 || finite(radius ?? 0) < 0) {
    throw new RangeError("Corner radii must be nonnegative");
  }
  let progress = finite(options.initialProgress ?? 0);
  let disposed = false;
  const style = element.style;
  const save = (name: string) => ({
    name, value: style.getPropertyValue(name), priority: style.getPropertyPriority(name),
  });
  const restore = ({ name, value, priority }: ReturnType<typeof save>) => style.setProperty(name, value, priority);
  const saved = ["transform", "transform-origin", "transform-box"].map(save);
  let restingCorners: ReturnType<typeof save>[] = [];
  let lastRadius: string | undefined;
  let restingClip: ReturnType<typeof save> | undefined;
  let shape: ReturnType<typeof measure>;

  function resetCorners() {
    if (lastRadius === undefined) return;
    // An inline style changed by the rendering framework while the cover
    // was open becomes the new endpoint on refresh.
    if (style.getPropertyValue("border-radius") === lastRadius) restingCorners.forEach(restore);
    lastRadius = undefined;
  }

  function resetClip() {
    if (restingClip) restore(restingClip);
    restingClip = undefined;
    cornerLayerOf(element)?.match(undefined);
  }

  function measure() {
    const start = source.getBoundingClientRect();
    const end = element.getBoundingClientRect();
    if (!(start.width > 0 && start.height > 0 && end.width > 0 && end.height > 0)) return;

    // Allow spring overshoot. If extrapolation could reverse either axis,
    // stop the whole path where its shorter dimension would vanish.
    let low = -Infinity, high = Infinity;
    for (const [a, b] of [[start.width, end.width], [start.height, end.height]] as const) {
      const floor = Math.min(1, a, b);
      if (a < b) low = Math.max(low, (floor - a) / (b - a));
      if (a > b) high = Math.min(high, (floor - a) / (b - a));
    }
    const css = element.ownerDocument.defaultView?.getComputedStyle?.(element);
    return {
      low, high, dx: start.left - end.left, dy: start.top - end.top,
      sx: start.width / end.width, sy: start.height / end.height,
      width: end.width, height: end.height,
      from: sourceRadius === undefined ? cornerRadiiOf(source, start.width, start.height)
        : Math.min(sourceRadius, start.width / 2, start.height / 2),
      gap: exteriorGap(element,css),
      to: radius === undefined ? cornerRadiiOf(element, end.width, end.height, css)
        : Math.min(radius, end.width / 2, end.height / 2),
    };
  }

  function paint() {
    if (!shape) {
      style.setProperty("transform", "none");
      resetClip();
      return;
    }
    const p = Math.max(shape.low, Math.min(shape.high, progress));
    const t = 1 - p;
    const sx = 1 + t * (shape.sx - 1), sy = 1 + t * (shape.sy - 1);
    style.setProperty("transform", p === 1 ? "none" :
      `translate(${shape.dx * t}px, ${shape.dy * t}px) scale(${sx}, ${sy})`);
    const layer = cornerLayerOf(element);
    const handoff = p === 1 && radius === undefined && !layer && automaticCornerRefresh(element);
    if (handoff) {
      resetCorners();
      resetClip();
      handoff();
      return;
    }
    if (!shape.from && !shape.to && sourceRadius === undefined && radius === undefined) {
      resetClip();
      return;
    }
    const frame = cornerFrame(shape.width, shape.height, sx, sy, t,
      shape.from, shape.to, layer ? undefined : shape.gap);
    if (lastRadius === undefined) restingCorners = corners.map(save);
    style.setProperty("border-radius", frame.radius);
    lastRadius = style.getPropertyValue("border-radius");
    if (layer) layer.match(frame.clip);
    else {
      restingClip ??= save("clip-path");
      style.setProperty("clip-path", frame.clip, restingClip.priority);
    }
  }

  function refresh() {
    if (disposed) return;
    // Read the untransformed border box even during a partially completed
    // gesture. Repeated refreshes never accumulate transform rounding errors.
    style.setProperty("transform", "none");
    resetCorners();
    try { shape = measure(); } finally { paint(); }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    owners.delete(element);
    saved.forEach(restore);
    resetCorners();
    resetClip();
  }

  owners.add(element);
  try {
    style.setProperty("transform-origin", "0 0");
    style.setProperty("transform-box", "border-box");
    refresh();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    get progress() { return progress; },
    set(next) {
      if (disposed) return;
      progress = finite(next);
      paint();
    },
    refresh, dispose,
  };
}
