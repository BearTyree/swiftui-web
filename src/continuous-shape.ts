import { registerCornerLayer } from "./matched-corners.js";
import { roundedRectangle, type RoundedRectangleOptions } from "./geometry.js";

export interface ContinuousShapeOptions {
  /** Clip the host, wrap its contents, or expose --ui-continuous-shape for a painted background. */
  layer?: "clip" | "content" | "background";
  /** Uniform radius in CSS pixels. Defaults to the host's top-left CSS radius. */
  cornerRadius?: number;
  curve?: RoundedRectangleOptions["curve"];
}

/**
 * Apply continuous corners without cutting off a control's focus ring or a
 * cover's outer shadow. For "background" use clip-path:var(--ui-continuous-shape)
 * on the control's ::before or ::after. For "content" use a positioned,
 * explicitly sized container with no border, padding or layout-dependent children.
 * Its content wrapper follows inline radius changes during matched transitions.
 */
export function attachContinuousShape(host: HTMLElement, options: ContinuousShapeOptions = {}) {
  const { layer = "clip", cornerRadius, curve = "g2" } = options;
  const view = host.ownerDocument.defaultView;
  if (!view) throw new Error("Continuous shapes require a window");
  if (cornerRadius !== undefined && (!Number.isFinite(cornerRadius) || cornerRadius < 0)) {
    throw new RangeError("Expected a finite, nonnegative corner radius");
  }
  if (curve !== "g2" && curve !== "swiftUI") throw new RangeError("Unknown curve");
  const mask = layer === "content" ? host.ownerDocument.createElement("div") : undefined;
  const overflow = mask && ["overflow-x", "overflow-y"].map(name => ({
    name, value: host.style.getPropertyValue(name), priority: host.style.getPropertyPriority(name),
  }));
  if (mask) {
    // The inner mask owns clipping. A second clip on the outer element
    // would cut back its shoulders and the outer shadow during a zoom.
    host.style.overflow = "visible";
    mask.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:inherit";
    mask.append(...host.childNodes);
    host.append(mask);
  }
  const target = mask ?? host;
  const property = layer === "background" ? "--ui-continuous-shape" : "clip-path";
  const clip = registerCornerLayer(host, target, property, () => cornerRadius);
  let width = target.offsetWidth, height = target.offsetHeight;
  let disposed = false;
  let last = "";

  function draw(css: string) {
    const value = parseFloat(css);
    const radius = cornerRadius ?? (Number.isFinite(value)
      ? Math.max(0, css.endsWith("%") ? value * Math.min(width, height) / 100 : value) : 0);
    const key = width + ":" + height + ":" + radius;
    if (disposed || key === last) return;
    last = key;
    const shape = roundedRectangle({ width, height, cornerRadius:radius, curve });
    clip.paint(shape.clipPath);
  }
  function refresh() {
    if (disposed) return;
    if (!observer) {
      width = target.offsetWidth;
      height = target.offsetHeight;
    }
    draw(cornerRadius === undefined ? view!.getComputedStyle(host).borderTopLeftRadius : "");
  }
  const observer = view.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (!entry || disposed) return;
    const style = view.getComputedStyle(host);
    const size = entry.borderBoxSize?.[0];
    const vertical = /^(vertical|sideways)/.test(style.writingMode);
    width = size ? (vertical ? size.blockSize : size.inlineSize) : target.offsetWidth;
    height = size ? (vertical ? size.inlineSize : size.blockSize) : target.offsetHeight;
    draw(style.borderTopLeftRadius);
  });
  observer?.observe(target, { box:"border-box" });
  // Only track author changes. Matched geometry already draws the mask
  // directly in visible coordinates during a gesture.
  const motion = mask && cornerRadius === undefined && view.MutationObserver
    ? new view.MutationObserver(() => {
      if (clip.isMatching) return;
      const inline = host.style.borderTopLeftRadius;
      if (/^[\d.]+px/.test(inline)) draw(inline);
      else refresh();
    }) : undefined;
  motion?.observe(host, {attributes:true, attributeFilter:["style"]});
  refresh();
  return {
    refresh,
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      motion?.disconnect();
      clip.dispose();
      if (mask && overflow) {
        mask.replaceWith(...mask.childNodes);
        for (const {name, value, priority} of overflow) host.style.setProperty(name, value, priority);
      }
    },
  };
}
