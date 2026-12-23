import type { RectangleCornerRadii } from "./geometry.js";
import { fitCornerRadii } from "./rectangle-path.js";

/** A matched animation temporarily owns the same decorative layer as the
 * resting shape. Resize observers can keep its resting path up to date
 * without replacing a frame of the interactive path. */
interface CornerLayer {
  readonly radius: (width: number, height: number) => number | RectangleCornerRadii | undefined;
  match(path: string | undefined): void;
}

const layers = new WeakMap<Element, CornerLayer>();
const automatic = new WeakMap<Element, () => void>();

/** A hidden dialog can go directly to its final size before ResizeObserver
 * gets a turn. Hand its clip back to the automatic renderer synchronously. */
export function registerAutomaticCornerRefresh(host: Element, refresh?: () => void) {
  if (refresh) automatic.set(host, refresh);
  else automatic.delete(host);
}

export function automaticCornerRefresh(host: Element) {
  return automatic.get(host);
}

export function hasCornerLayer(host: Element) {
  return layers.has(host);
}

/** Preserve the exterior only when the host paints there. On clipped
 * artwork the browser antialiases the original circular edge independently.
 * Exclude that extra device pixel without thinning solid focus rings. */
export function exteriorGap(host:HTMLElement, css?:CSSStyleDeclaration) {
  if (!css) return;
  if (css.outlineStyle && css.outlineStyle !== "none" && host.matches(":focus-visible")) return 0;
  if (!css.boxShadow || css.boxShadow === "none") return;
  const outer = css.boxShadow.split(/,(?![^(]*\))/).filter(part=>!part.includes("inset"));
  if (!outer.length) return;
  if (css.overflowX !== "hidden" && css.overflowX !== "clip") return 0;
  if (outer.some(value=>value.includes("0px 0px 0px "))) return 0;
  return 1 / Math.max(1,host.ownerDocument.defaultView?.devicePixelRatio ?? 1);
}

// A percentage uses the shorter dimension so 50% yields a capsule in
// either orientation. Matched and resting views must resolve it identically.
export function cssRadius(css: string, limit: number) {
  const value = parseFloat(css);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, css.endsWith("%") ? value * limit / 100 : value);
}

/** Resolve physical CSS corners once, including oversized or touching pairs.
 * Equal radii keep the scalar transition path. */
export function cornerRadiiOf(host: Element, width: number, height: number, style?: CSSStyleDeclaration) {
  const limit = Math.min(width, height);
  const explicit = layers.get(host)?.radius(width,height);
  if (explicit !== undefined) return typeof explicit === "number" ? Math.min(explicit, limit / 2) : explicit;
  const css = style ?? host.ownerDocument.defaultView?.getComputedStyle?.(host);
  if (!css) return 0;
  const first = css.borderTopLeftRadius ?? "";
  const tl = cssRadius(first, limit);
  const tr = cssRadius(css.borderTopRightRadius ?? first, limit);
  const br = cssRadius(css.borderBottomRightRadius ?? first, limit);
  const bl = cssRadius(css.borderBottomLeftRadius ?? first, limit);
  if (tl === tr && tl === br && tl === bl) return Math.min(tl, limit / 2);
  return fitCornerRadii(width, height, {
    topLeading: tl, topTrailing: tr, bottomTrailing: br, bottomLeading: bl,
  });
}

export function registerCornerLayer(
  host: HTMLElement, target: HTMLElement, property: string, radius: CornerLayer["radius"],
) {
  const { style } = target;
  const previous = style.getPropertyValue(property);
  const priority = style.getPropertyPriority(property);
  let resting = previous;
  let matched = false;
  const layer = {
    radius,
    get isMatching() { return matched; },
    paint(path: string) {
      if (!matched) style.setProperty(property, path, priority);
      resting = path;
      if (layers.get(host) !== layer) {
        layers.set(host, layer);
        automatic.get(host)?.();
      }
    },
    match(path: string | undefined) {
      if (!matched && path === undefined) return;
      matched = path !== undefined;
      style.setProperty(property, path ?? resting, priority);
    },
    dispose() {
      if (layers.get(host) !== layer) return;
      layers.delete(host);
      style.setProperty(property, previous, priority);
      automatic.get(host)?.();
    },
  };
  return layer;
}

export function cornerLayerOf(host: Element) {
  return layers.get(host);
}
