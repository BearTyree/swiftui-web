import { cornerCubics, fullExtent } from "./corner-curve.js";
import type { RectangleCornerRadii, RoundedRectanglePath, UnevenRoundedRectangleOptions } from "./geometry.js";

// Retain a smaller neighbor's radius. If both exceed half the side, split evenly.
function fit(a: number, b: number, length: number): [number, number] {
  return [
    Math.min(a, length - Math.min(b, length / 2)),
    Math.min(b, length - Math.min(a, length / 2)),
  ];
}

export function fitCornerRadii(
  w: number, h: number, cornerRadii: Partial<RectangleCornerRadii>, inset = 0,
): RectangleCornerRadii {
  const radius = (value = 0) => {
    if (!Number.isFinite(value)) throw new RangeError('Corner radii must be finite.');
    return Math.max(0, value - inset);
  };
  let [tl, tr] = fit(radius(cornerRadii.topLeading), radius(cornerRadii.topTrailing), w);
  let [bl, br] = fit(radius(cornerRadii.bottomLeading), radius(cornerRadii.bottomTrailing), w);
  [tl, bl] = fit(tl, bl, h);
  [tr, br] = fit(tr, br, h);
  return { topLeading: tl, topTrailing: tr, bottomLeading: bl, bottomTrailing: br };
}

function path(svgPath: string, cornerRadii: RectangleCornerRadii): RoundedRectanglePath {
  return { svgPath, clipPath: `path("${svgPath}")`, cornerRadii };
}

/** Solve in visible coordinates, then write in the receiving layer's local space. */
export function rectanglePath(options: UnevenRoundedRectangleOptions, sx = 1, sy = 1): RoundedRectanglePath {
  const {
    width, height, inset = 0, style = 'continuous', curve = 'g2',
    layoutDirection = 'leftToRight', cornerRadii,
  } = options;
  if (![width, height, inset].every(Number.isFinite) || width < 0 || height < 0) {
    throw new RangeError('Width and height must be finite and nonnegative. Inset must be finite.');
  }
  if ((style !== 'continuous' && style !== 'circular') || (curve !== 'g2' && curve !== 'swiftUI')) {
    throw new RangeError('Unknown rounded corner style or curve.');
  }
  if (layoutDirection !== 'leftToRight' && layoutDirection !== 'rightToLeft') {
    throw new RangeError('Unknown layout direction.');
  }

  const w = Math.max(0, width - 2 * inset);
  const h = Math.max(0, height - 2 * inset);
  if (!Number.isFinite(w + h)) throw new RangeError('The inset bounds are too large.');
  const resolved = fitCornerRadii(w, h, cornerRadii, inset);
  let { topLeading: tl, topTrailing: tr, bottomLeading: bl, bottomTrailing: br } = resolved;
  if (!w || !h) return path(`M${width / 2 / sx} ${height / 2 / sy}Z`, resolved);
  if (layoutDirection === 'rightToLeft') {
    [tl, tr] = [tr, tl];
    [bl, br] = [br, bl];
  }

  // Share the available space proportionally along each edge. Compression
  // on a short side leaves the opposite axis free to use the full shoulder.
  const limit = style === 'circular' ? 1 : fullExtent;
  const edge = (length: number, sum: number) => ({
    extent: Math.max(1, Math.min(limit, length / sum)),
    filled: sum * limit >= length,
  });
  const top = edge(w, tl + tr);
  const right = edge(h, tr + br);
  const bottom = edge(w, bl + br);
  const left = edge(h, tl + bl);
  const rightX = width - inset;
  const bottomY = height - inset;
  const native = curve === 'swiftUI';
  const point = (x: number, y: number) => `${x / sx} ${y / sy}`;
  const start = point(rightX, bottomY - br * right.extent);
  let d = 'M' + start;
  function corner(
    r: number, from: typeof right, to: typeof right,
    project: (x: number, y: number) => string,
  ): void {
    const p = (x: number, y: number) => project(x * r, y * r);
    // Share the previous endpoint where shoulders meet. Independent rounding
    // can otherwise produce tiny reversed lines at a fully compressed seam.
    if (from !== right && !from.filled) d += 'L' + p(from.extent, 0);
    if (!r) return;
    const end = to === right && to.filled ? start : p(0, to.extent);
    if (style === 'circular') {
      // SwiftUI's cubic approximation to a circular quadrant.
      const k = 0.4477152502;
      d += `C${p(k, 0)} ${p(0, k)} ${end}`;
      return;
    }
    const curves = cornerCubics(from.extent, to.extent, native);
    for (let i = 0; i < curves.length; i++) {
      const [,, x1, y1, x2, y2, x3, y3] = curves[i]!;
      d += `C${p(x1, y1)} ${p(x2, y2)} ${i === curves.length - 1 ? end : p(x3, y3)}`;
    }
  }
  corner(br, right, bottom, (x, y) => point(rightX - y, bottomY - x));
  corner(bl, bottom, left, (x, y) => point(inset + x, bottomY - y));
  corner(tl, left, top, (x, y) => point(inset + y, inset + x));
  corner(tr, top, right, (x, y) => point(rightX - x, inset + y));
  return path(d + 'Z', resolved);
}
