import { registerCornerLayer } from "./matched-corners.js";
import { fitCornerRadii } from "./rectangle-path.js";
import {
  roundedRectangle, unevenRoundedRectangle,
  type RoundedRectangleOptions, type UnevenRoundedRectangleOptions,
} from "./geometry.js";

export type RoundedClipOptions =
  | (Omit<RoundedRectangleOptions, "width" | "height"> & { readonly cornerRadii?: never })
  | (Omit<UnevenRoundedRectangleOptions, "width" | "height"> & { readonly cornerRadius?: never });

export interface RoundedClipBinding {
  /** Use the latest observed box. Pending size changes are applied by ResizeObserver before paint. */
  update(options: RoundedClipOptions): void;
  /** Stop observing and restore the previous inline clip-path. */
  dispose(): void;
}

/**
 * Clip a decorative layer. Keep focus rings and shadows on an unclipped parent.
 * Layout offsets give an immediate, transform-independent border box. The
 * observer refines it to fractional CSS pixels before paint. Without a
 * ResizeObserver, sizes are sampled only on attachment and explicit updates.
 */
export function attachRoundedClip(element: HTMLElement, options: RoundedClipOptions): RoundedClipBinding {
  const view = element.ownerDocument.defaultView;
  const layer = registerCornerLayer(element, element, "clip-path", (w, h) => {
    // A hidden layer's last observed size may still be zero when revealed.
    const inset = options.inset ?? 0;
    if (!options.cornerRadii) return Math.max(0, options.cornerRadius - inset);
    const radii = fitCornerRadii(Math.max(0,w - 2 * inset), Math.max(0,h - 2 * inset), options.cornerRadii, inset);
    if (options.layoutDirection !== "rightToLeft") return radii;
    return { topLeading: radii.topTrailing, topTrailing: radii.topLeading,
      bottomLeading: radii.bottomTrailing, bottomTrailing: radii.bottomLeading };
  });
  let width = element.offsetWidth;
  let height = element.offsetHeight;
  let disposed = false;

  function draw(shape: RoundedClipOptions, w: number, h: number): void {
    const path = shape.cornerRadii === undefined
      ? roundedRectangle({ ...shape, width: w, height: h })
      : unevenRoundedRectangle({ ...shape, width: w, height: h });
    layer.paint(path.clipPath);
    options = shape;
    width = w;
    height = h;
  }

  draw(options, width, height);
  const observer = view?.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (disposed || !entry) return;
    const size = entry.borderBoxSize?.[0];
    let w: number, h: number;
    if (size) {
      // ResizeObserver reports logical axes. CSS path() uses physical x and y.
      const mode = view.getComputedStyle(element).writingMode;
      const vertical = mode.startsWith("vertical") || mode.startsWith("sideways");
      w = vertical ? size.blockSize : size.inlineSize;
      h = vertical ? size.inlineSize : size.blockSize;
    } else {
      // Older observers only expose contentRect, which excludes padding and borders.
      w = element.offsetWidth;
      h = element.offsetHeight;
    }
    if (w !== width || h !== height) draw(options, w, h);
  });
  observer?.observe(element, { box: "border-box" });

  return {
    update(next) {
      if (disposed) return;
      if (observer) draw(next, width, height);
      else draw(next, element.offsetWidth, element.offsetHeight);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      layer.dispose();
    },
  };
}
