import { cornerCubics, fullExtent } from "./corner-curve.js";
import type { RectangleCornerRadii } from "./geometry.js";
import { fitCornerRadii } from "./rectangle-path.js";

type Radii = number | RectangleCornerRadii;

/**
 * The box is local to the animated element. Fit the G² shoulders in visible
 * space, then divide out its scale so a wide-to-tall morph keeps round corners.
 * Always emit 12 cubic segments and 3 lines, even for zero-length shoulders.
 * Web Animations switches paths discretely if the command counts differ.
 */
export function transitionClip(width: number, height: number, radius: Radii, sx = 1, sy = 1): string {
  return `path("${transitionPath(width, height, radius, sx, sy)}")`;
}

export function transitionPath(width: number, height: number, radius: Radii, sx = 1, sy = 1): string {
  const w = width * sx, h = height * sy;
  const extent = (length: number, sum: number) =>
    sum ? Math.max(1, Math.min(fullExtent, length / sum)) : fullExtent;
  let path = "";
  // The local curve always runs horizontal to vertical. Reverse single-axis
  // reflections so all frames start on the top edge and wind the same way.
  function corner(right: boolean, bottom: boolean, r: number, curves: ReturnType<typeof cornerCubics>) {
    const reverse = right !== bottom;
    const point = (x: number, y: number) => {
      const dx = x * r / sx, dy = y * r / sy;
      return `${right ? width - dx : dx} ${bottom ? height - dy : dy}`;
    };
    for (let i = 0; i < curves.length; i++) {
      const [a,b,c,d,e,f,g,h] = curves[reverse ? curves.length - 1 - i : i]!;
      if (i === 0) path += (path ? "L" : "M") + (reverse ? point(g,h) : point(a,b));
      path += reverse ? `C${point(e,f)} ${point(c,d)} ${point(a,b)}` : `C${point(c,d)} ${point(e,f)} ${point(g,h)}`;
    }
  }
  if (typeof radius === "number") {
    const r = Math.max(0, Math.min(radius, w / 2, h / 2));
    const curves = cornerCubics(extent(w, 2 * r), extent(h, 2 * r), false);
    corner(false, false, r, curves);
    corner(false, true, r, curves);
    corner(true, true, r, curves);
    corner(true, false, r, curves);
  } else {
    // Adjacent corners share the available shoulder on their common edge.
    const { topLeading: tl, topTrailing: tr, bottomTrailing: br, bottomLeading: bl } =
      fitCornerRadii(w, h, radius);
    const top = extent(w, tl + tr), bottom = extent(w, bl + br);
    const left = extent(h, tl + bl), right = extent(h, tr + br);
    corner(false, false, tl, cornerCubics(top, left, false));
    corner(false, true, bl, cornerCubics(bottom, left, false));
    corner(true, true, br, cornerCubics(bottom, right, false));
    corner(true, false, tr, cornerCubics(top, right, false));
  }
  return path + "Z";
}
