import { cornerCubics, fullExtent } from "./corner-curve.js";
import type { RoundedCornerStyle } from "./geometry.js";

export interface GlassOptics {
  /** Default: fit to SwiftUI clear glass. Supplying physical parameters
   * selects Snell ray tracing unless a profile is specified explicitly. */
  readonly profile?: "swiftUI" | "physical";
  /** SwiftUI glass uses continuous corners. Full-radius squares and the
   * physical profile default to circular unless explicitly overridden. */
  readonly cornerStyle?: RoundedCornerStyle;
  /** Shoulder width in CSS px. */
  readonly bevel?: number;
  /** Thickness at the flat center in CSS px. Defaults to twice the bevel. */
  readonly depth?: number;
  /** Index relative to air. The default is 1.5. Use 1 to disable the lens. */
  readonly refractiveIndex?: number;
}

export interface GlassField {
  readonly width: number;
  readonly height: number;
  /** Interleaved offsets in raster pixels. Read the backdrop at (x + dx, y + dy). */
  readonly offsets: Float32Array;
  /** Reflection intensity. The physical profile also has negative shading. */
  readonly highlights: Float32Array;
  /** Optional, wider light response on a control carrying foreground ink. */
  readonly reflections?: Float32Array;
}

interface Tangent {
  x: number; y: number;
  nx: number; ny: number;
  curvature: number;
  intercept: number; start: number;
}

// The signed interior distance to a convex shape is the minimum distance
// to its supporting lines. On one scanline these distances are straight
// lines in x with decreasing slopes. Build their lower envelope once per
// row so that a pixel only needs its nearest tangent, even at a medial axis.
function cornerField(w: number, h: number, r: number) {
  const ex = Math.min(w / 2, fullExtent * r);
  const ey = Math.min(h / 2, fullExtent * r);
  const samples: Tangent[] = [];
  // Rotate the local incoming axis onto the left edge of the lens.
  for (const [y0,x0,y1,x1,y2,x2,y3,x3] of cornerCubics(ey / r, ex / r, false)) {
    const steps = 32;
    for (let i = 0; i < steps; i++) {
      const t = i / steps, a = 1 - t;
      const x = r * (a*a*a*x0 + 3*a*t*(a*x1 + t*x2) + t*t*t*x3);
      const y = r * (a*a*a*y0 + 3*a*t*(a*y1 + t*y2) + t*t*t*y3);
      const vx = 3*(a*a*(x1-x0) + 2*a*t*(x2-x1) + t*t*(x3-x2));
      const vy = 3*(a*a*(y1-y0) + 2*a*t*(y2-y1) + t*t*(y3-y2));
      const ax = 6*(a*(x2-2*x1+x0) + t*(x3-2*x2+x1));
      const ay = 6*(a*(y2-2*y1+y0) + t*(y3-2*y2+y1));
      const speed = Math.sqrt(vx*vx + vy*vy);
      const curvature = (vx*ay - vy*ax) / (r * speed**3);
      samples.push({x, y, nx:-vy/speed, ny:vx/speed, curvature, intercept:0, start:0});
    }
  }
  samples.push({x:ex, y:0, nx:0, ny:1, curvature:0, intercept:0, start:0});
  const lines: Tangent[] = [];
  let current = 0;
  return {
    ex, ey,
    setRow(y: number) {
      current = 0;
      lines.length = 0;
      for (const line of samples) {
        line.intercept = line.ny * (y - line.y) - line.nx * line.x;
        while (lines.length) {
          const prev = lines[lines.length - 1]!;
          line.start = (line.intercept - prev.intercept) / (prev.nx - line.nx);
          if (line.start > prev.start) break;
          lines.pop();
        }
        if (!lines.length) line.start = -Infinity;
        lines.push(line);
      }
    },
    nearest(x: number) {
      while (current + 1 < lines.length && x >= lines[current + 1]!.start) current++;
      return lines[current]!;
    },
  };
}

/**
 * Precompute a rounded glass lens for an axis-aligned control. Input lengths
 * are CSS pixels, scale is raster pixels per CSS pixel. Cache while the control
 * moves. Clip the result to the control's shape when compositing.
 *
 * The default displacement approximates the centerline of a SwiftUI clear
 * capsule. The physical model instead traces rays normal to the screen,
 * ending on a flat image plane touching the back of the glass. The calibrated
 * profile confines its screen-space reflections to the first point.
 */
export function glassField(
  width: number, height: number, radius: number, scale: number, options: GlassOptics = {}, control = false,
): GlassField {
  const short = Math.min(width, height);
  const physical = options.depth !== undefined || options.refractiveIndex !== undefined || options.bevel !== undefined;
  const native = (options.profile ?? (physical ? "physical" : "swiftUI")) === "swiftUI";
  const circle = width === height && radius >= short / 2;
  const style = options.cornerStyle ?? (native && !circle ? "continuous" : "circular");
  if (style !== "continuous" && style !== "circular") throw new RangeError("Unknown glass corner style");
  const shoulder = native ? Math.min(19.47, short * 0.3504) : Math.min(16, short * 0.2);
  const { bevel = shoulder, refractiveIndex: index = 1.5 } = options;
  const depth = options.depth ?? Math.min(short, 2 * bevel);
  if (![width, height, radius, scale, bevel, depth, index].every(Number.isFinite)
    || short < 0 || radius < 0 || scale <= 0 || bevel < 0 || depth < 0 || index < 1) {
    throw new RangeError("Glass requires finite nonnegative lengths, positive scale and index >= 1.");
  }
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const thickness = depth * scale;
  // The largest possible offset is bounded by thickness * index at grazing incidence.
  if (![w, h, w * h * 2].every(Number.isSafeInteger) || !Number.isFinite(Math.fround(thickness * index))) {
    throw new RangeError("Glass raster or displacement exceeds the field's numeric range.");
  }
  const offsets = new Float32Array(w * h * 2);
  const highlights = new Float32Array(w * h);
  const reflections = native && control ? new Float32Array(w * h) : undefined;
  const field: GlassField = { width: w, height: h, offsets, highlights, ...(reflections && { reflections }) };
  if (!w || !h || !bevel || !Math.fround(thickness) || index === 1) return field;

  const r = Math.min(radius * scale, w / 2, h / 2);
  const b = Math.min(bevel * scale, w / 2, h / 2);
  const corner = style === "continuous" && r > 0 ? cornerField(w, h, r) : undefined;
  const f0 = ((index - 1) / (index + 1)) ** 2;
  // Least-squares fit on clear capsules 44, 48, 54 and 64 pt tall.
  // Cap extrapolation on larger panels. See tools/GlassReference.swift.
  const amplitude = Math.min(short, 64) * scale * 0.62456;

  function write(i: number, dx: number, dy: number, light: number, glint: number, shade: number) {
    offsets[2 * i] = dx;
    offsets[2 * i + 1] = dy;
    const reflection = glint * (0.1 + (light > 0 ? 1 : 0.83) * light * light);
    highlights[i] = Math.min(1, reflection - shade * (1 - 0.55 * light));
  }

  // Trace just one quadrant, skipping the flat center for large controls.
  for (let y = 0; y < h / 2; y++) {
    const dy = y + 0.5;
    const cy = Math.max(0, r - dy);
    const row = corner && dy < corner.ey ? corner : undefined;
    row?.setRow(dy);
    const end = dy < b ? w / 2 : Math.max(row?.ex ?? r, b);
    for (let x = 0; x < end; x++) {
      const dx = x + 0.5;
      // Inward distance and inward unit normal at the closest boundary.
      let d = Math.min(dx, dy);
      let nx = dx < dy ? 1 : 0;
      let ny = 1 - nx;
      if (row && dx < row.ex) {
        const line = row.nearest(dx);
        d = line.nx * dx + line.intercept;
        if (d < 0) continue;
        nx = line.nx;
        ny = line.ny;
        // Refine the tangent using the curve's local circle of curvature.
        // This keeps the normals smooth between adjacent samples, without
        // a per-pixel iterative closest-point solve.
        const k = line.curvature;
        if (k > 0) {
          const ux = nx - k * (dx - line.x), uy = ny - k * (dy - line.y);
          const length = Math.sqrt(ux*ux + uy*uy);
          if (length > 0) {
            d = (1 - length) / k;
            if (d < 0) continue;
            nx = ux / length;
            ny = uy / length;
          }
        }
      } else if (cy > 0 && dx < r) {
        const cx = r - dx;
        const length = Math.sqrt(cx * cx + cy * cy);
        d = r - length;
        if (d < 0) continue;
        nx = cx / length;
        ny = cy / length;
      }
      if (d >= b) continue;
      // For a small symmetric corner the bevel can reach the diagonal
      // where both edges are equally close. Use their bisector so a
      // quarter-turn or a change of raster scale cannot flip that ray.
      if (dx === dy && corner && corner.ex === corner.ey) nx = ny = Math.SQRT1_2;

      const tl = y * w + x;
      const tr = y * w + w - 1 - x;
      if (native) {
        const offset = amplitude * (1 - (d / b) ** 0.58854) ** 1.75033;
        const ox = nx * offset, oy = ny * offset;
        // The top and bottom reflect equally. The sides have no inner shadow.
        // Measure the edge in points, independently of the sampling density.
        const t = d / scale;
        const facing = t < 1 || reflections ? ny ** 1.42 : 0;
        const light = t < 1 ? facing * (.94 - .66 * t) : 0;
        const bl = w * h - 1 - tr, br = w * h - 1 - tl;
        offsets[2*tl] = offsets[2*bl] = ox;
        offsets[2*tr] = offsets[2*br] = -ox;
        offsets[2*tl+1] = offsets[2*tr+1] = oy;
        offsets[2*bl+1] = offsets[2*br+1] = -oy;
        highlights[tl] = highlights[tr] = highlights[bl] = highlights[br] = light;
        if (reflections && t < 10) {
          // A narrow glint and a soft falloff, measured separately from
          // displacement. No shading or opacity change along the shoulder.
          const edge = Math.max(0, .80 - .73 * t) + .40 * Math.exp(-.55 * t);
          // Native controls catch slightly less light along the lower lip.
          reflections[tl] = reflections[tr] = facing * edge;
          reflections[bl] = reflections[br] = facing * edge * .90;
        }
        continue;
      }
      // z(d) = thickness/2 * (1 + sqrt(1 - u³)), u = 1 - d/bevel.
      // Both slope and curvature vanish where the shoulder meets the flat.
      // Normalize (dz/du, dd/du) by magnitude to avoid a divide at the rim.
      const u = 1 - d / b;
      const q = Math.sqrt(1 - u * u * u);
      const rise = 0.75 * thickness * u * u;
      const run = b * q;
      const normal = Math.sqrt(rise * rise + run * run);
      const sinI = rise / normal;
      const cosI = run / normal;

      // Snell's law, followed by z * tan(incidence - transmission).
      const sinT = sinI / index;
      const cosT = Math.sqrt(1 - sinT * sinT);
      const bend = (sinI * cosT - cosI * sinT) / (cosI * cosT + sinI * sinT);
      const offset = thickness * 0.5 * (1 + q) * bend;
      const ox = nx * offset;
      const oy = ny * offset;

      // Schlick reflectance, a narrow softbox above left, weaker bounce
      // opposite, and a shaded lip. Fade all three to zero on the flat.
      const fresnel = f0 + (1 - f0) * (1 - cosI) ** 5;
      const left = 0.6 * nx + 0.8 * ny;
      const right = -0.6 * nx + 0.8 * ny;
      const glint = (0.55 * fresnel + 0.85 * Math.exp(-1.7 * d / scale)) * sinI;
      const shade = 0.1 * sinI * sinI;
      write(tl, ox, oy, left, glint, shade);
      write(tr, -ox, oy, right, glint, shade);
      write(w * h - 1 - tr, ox, -oy, -right, glint, shade);
      write(w * h - 1 - tl, -ox, -oy, -left, glint, shade);
    }
  }
  return field;
}
