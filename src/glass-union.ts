import { cornerCubics, fullExtent } from "./corner-curve.js";
import { roundedRectangle, unevenRoundedRectangle, type RectangleCornerRadii } from "./geometry.js";
import { fitCornerRadii } from "./rectangle-path.js";

export type GlassRect = {
  x: number; y: number; width: number; height: number; radius: number; circular?: boolean;
  cornerRadii?: RectangleCornerRadii;
};

type Sample = { x: number; y: number; nx: number; ny: number; radius: number };
type Shape = GlassRect & { circle: boolean; samples?: Sample[] };

function shape(rect: GlassRect, inset: number): Shape {
  const { x, y, width, height, radius } = rect;
  if (![x, y, width, height, radius].every(Number.isFinite) || width < 0 || height < 0)
    throw new RangeError("Glass requires finite coordinates and nonnegative dimensions.");
  const w = Math.max(0, width - 2 * inset), h = Math.max(0, height - 2 * inset);
  const radii = rect.cornerRadii && fitCornerRadii(w, h, rect.cornerRadii, inset);
  const r = radii ? Math.max(...Object.values(radii)) : Math.max(0, Math.min(radius - inset, w / 2, h / 2));
  const circle = !radii && w === h && r === w / 2 && (rect.circular ?? true);
  return {
    x: x + inset, y: y + inset, width: w, height: h,
    radius: r, circular: rect.circular ?? circle, circle, ...(radii && {cornerRadii: radii}),
  };
}

function body({ x, y, width, height, radius, circular, cornerRadii }: Shape): string {
  const style = circular ? "circular" : "continuous";
  const { svgPath } = cornerRadii ? unevenRoundedRectangle({ width, height, cornerRadii, style })
    : roundedRectangle({ width, height, cornerRadius: radius, style });
  // The shared shape writer emits absolute M/L/C coordinates in x,y pairs.
  let i = 0;
  return !x && !y ? svgPath : svgPath.replace(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi,
    value => String(Number(value) + (i++ % 2 ? y : x)));
}

// A disk of radius q can roll around either outline. Where its two center
// tracks intersect we know the contact points and both tangent directions.
// Only the tracks are sampled. The painted bodies keep their exact cubics.
function quadrant(r: number, ex: number, ey: number, q: number, circular = false): Sample[] {
  const corner: Sample[] = [];
  if (circular || !r) {
    for (let i = 0; i <= 24; i++) {
      const nx = Math.cos(i * Math.PI / 48), ny = Math.sin(i * Math.PI / 48);
      corner.push({ x: r - (r + q) * nx, y: r - (r + q) * ny, nx, ny, radius: r });
    }
  } else {
    for (const [y0,x0,y1,x1,y2,x2,y3,x3] of cornerCubics(ey, ex, false)) {
      for (let i = corner.length ? 1 : 0; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        const x = r * (u*u*u*x0 + 3*t*u*(u*x1 + t*x2) + t*t*t*x3);
        const y = r * (u*u*u*y0 + 3*t*u*(u*y1 + t*y2) + t*t*t*y3);
        const dx = u*u*(x1-x0) + 2*u*t*(x2-x1) + t*t*(x3-x2);
        const dy = u*u*(y1-y0) + 2*u*t*(y2-y1) + t*t*(y3-y2);
        const length = Math.hypot(dx, dy);
        const nx = -dy / length, ny = dx / length;
        corner.push({ x: x - q * nx, y: y - q * ny, nx, ny, radius: r });
      }
    }
  }
  return corner;
}

function track(s: Shape, q: number): Sample[] {
  if (s.samples) return s.samples;
  const { width, height, radius: r } = s;
  const { topLeading: tl, topTrailing: tr, bottomLeading: bl, bottomTrailing: br } =
    s.cornerRadii ?? { topLeading: r, topTrailing: r, bottomLeading: r, bottomTrailing: r };
  const points: Sample[] = [];
  let shared: Sample[] | undefined;
  function add(sx: number, sy: number, radius: number, horizontal: number, vertical: number) {
    const ex = Math.min(width / (radius + horizontal), fullExtent);
    const ey = Math.min(height / (radius + vertical), fullExtent);
    const corner = shared ?? quadrant(radius, ex, ey, q, s.circular);
    if (!s.cornerRadii) shared = corner;
    for (let i = 0; i < corner.length; ++i) {
      const p = corner[sx === sy ? i : corner.length - 1 - i]!;
      points.push({
        x: s.x + (sx > 0 ? width - p.x : p.x), y: s.y + (sy > 0 ? height - p.y : p.y),
        nx: sx * p.nx, ny: sy * p.ny, radius,
      });
    }
  }
  add(1, 1, br, bl, tr);
  add(-1, 1, bl, br, tl);
  add(-1, -1, tl, tr, bl);
  add(1, -1, tr, tl, br);
  return s.samples = points;
}

type Joint = [Sample, Sample];

function circleJoints(a: Shape, b: Shape, q: number): Joint[] {
  const ax = a.x + a.radius, ay = a.y + a.radius;
  const bx = b.x + b.radius, by = b.y + b.radius;
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  const ra = a.radius + q, rb = b.radius + q;
  if (d >= ra + rb || d <= Math.abs(ra - rb)) return [];
  const along = (d * d + ra * ra - rb * rb) / (2 * d);
  const across = Math.sqrt(Math.max(0, ra * ra - along * along));
  const joint = (v: number): Joint => {
    const x = ax + (along * dx - v * dy) / d, y = ay + (along * dy + v * dx) / d;
    return [{ x, y, nx: (x - ax) / ra, ny: (y - ay) / ra, radius: a.radius },
      { x, y, nx: (x - bx) / rb, ny: (y - by) / rb, radius: b.radius }];
  };
  return [joint(-across), joint(across)];
}

function interpolate(a: Sample, b: Sample, t: number): Sample {
  const nx = a.nx + t * (b.nx - a.nx), ny = a.ny + t * (b.ny - a.ny);
  const length = Math.hypot(nx, ny);
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), nx: nx / length, ny: ny / length,
    radius: (1-t) * a.radius + t * b.radius };
}

// Traversing the first convex track gives all crossings in clockwise order,
// including the four separate concavities of two perpendicular pills.
function joints(a: Shape, b: Shape, q: number): Joint[] {
  if (a.circle && b.circle) return circleJoints(a, b, q);
  const first = track(a, q), second = track(b, q), result: Joint[] = [];
  let p = first.at(-1)!;
  for (const end of first) {
    const left = Math.min(p.x, end.x), right = Math.max(p.x, end.x);
    const top = Math.min(p.y, end.y), bottom = Math.max(p.y, end.y);
    const start = p;
    p = end;
    if (right < b.x - q || left > b.x + b.width + q || bottom < b.y - q || top > b.y + b.height + q)
      continue;
    const dx = end.x - start.x, dy = end.y - start.y, index = result.length;
    let previous = second.at(-1)!, last = -1;
    for (const v of second) {
      const u = previous;
      previous = v;
      if (Math.max(u.x,v.x) < left || Math.min(u.x,v.x) > right ||
          Math.max(u.y,v.y) < top || Math.min(u.y,v.y) > bottom) continue;
      const du = v.x - u.x, dv = v.y - u.y, det = dx * dv - dy * du;
      if (!det) continue;
      const t = ((u.x - start.x) * dv - (u.y - start.y) * du) / det;
      const s = ((u.x - start.x) * dy - (u.y - start.y) * dx) / det;
      if (t < 0 || t >= 1 || s < 0 || s >= 1) continue;
      // A long straight edge can cross both sides of the other control.
      const pair: Joint = [interpolate(start, end, t), interpolate(u, v, s)];
      if (t < last) result.splice(index, 0, pair);
      else result.push(pair);
      last = t;
    }
  }
  return result;
}

function nearby(a: Shape, b: Shape, q: number): boolean {
  return a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
    a.x < b.x + b.width + 2*q && a.y < b.y + b.height + 2*q &&
    b.x < a.x + a.width + 2*q && b.y < a.y + a.height + 2*q;
}

function containsCenter(a: Shape, b: Shape, q: number): boolean {
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  const points = track(a, q);
  let p = points.at(-1)!;
  for (const end of points) {
    if ((end.x - p.x) * (y - p.y) < (end.y - p.y) * (x - p.x)) return false;
    p = end;
  }
  return true;
}

/** Strict edge-to-edge spacing. Contained controls also share one material. */
export function glassConnected(first: GlassRect, second: GlassRect, spacing: number): boolean {
  if (!Number.isFinite(spacing)) throw new RangeError("Glass spacing must be finite.");
  const a = shape(first, 0), b = shape(second, 0), q = Math.max(0, spacing / 2);
  if (!nearby(a, b, q)) return false;
  if (a.circle && b.circle)
    return Math.hypot(a.x+a.radius-b.x-b.radius, a.y+a.radius-b.y-b.radius) < a.radius+b.radius+2*q;
  return containsCenter(a, b, q) || containsCenter(b, a, q) || joints(a, b, q).length >= 2;
}

// Parallel faces would otherwise snap together along their entire common
// span at the spacing threshold. Start at its midpoint and open outwards,
// sliding the contacts along the tracks to keep the tangents aligned.
function parallelFaces(a: Shape, b: Shape, q: number, inset: number) {
  if (a.circle || b.circle) return;
  const dx = Math.max(b.x - a.x - a.width, a.x - b.x - b.width);
  const dy = Math.max(b.y - a.y - a.height, a.y - b.y - b.height);
  const gap = Math.max(dx,dy) - 2*inset;
  if (gap <= 0) return;
  const axis = dx > dy ? "y" : "x", normal = dx > dy ? "nx" : "ny";
  const sign = Math.sign(dx > dy ? b.x - a.x : b.y - a.y);
  function span(shape: Shape, side: number) {
    const face = track(shape,q).filter(p => p[normal] * side === 1).map(p => p[axis]);
    return [Math.min(...face), Math.max(...face)] as const;
  }
  const [l1,h1] = span(a,sign), [l2,h2] = span(b,-sign);
  const low = Math.max(l1,l2), high = Math.min(h1,h2);
  if (high <= low) return;
  const mid = (low + high) / 2;
  const open = Math.sqrt(Math.max(0, 1 - (gap / (2*(q-inset)))**2));
  function at(s: Shape, side: number, value: number, fallback: Sample) {
    const points = track(s,q);
    let p = points.at(-1)!;
    for (const v of points) {
      const delta = v[axis] - p[axis];
      if (delta && side * (p[normal] + v[normal]) > 0) {
        const t = (value - p[axis]) / delta;
        if (t >= 0 && t <= 1) return interpolate(p,v,t);
      }
      p = v;
    }
    return fallback;
  }
  return (p: Sample, r: Sample, limit: number) => {
    const distance = (p[axis] - mid) * open;
    return [at(a,sign,mid+distance,p), at(b,-sign,mid+distance,r),
      Math.min(Math.abs(distance), open*limit + (1-open)*Math.abs(distance))] as const;
  };
}

function bridge(a: Shape, b: Shape, q: number, inset: number): string {
  if (!nearby(a, b, q)) return "";
  const crossings = joints(a, b, q);
  if (!crossings.length || crossings.length % 2) return "";
  const slide = crossings.length === 2 && parallelFaces(a,b,q,inset);
  let path = "";
  for (let [p, r] of crossings) {
    // Enter and exit along the clockwise body tangents. Close through each
    // body's interior, so nonzero fill never punches holes in the controls.
    const cross = p.nx * r.ny - p.ny * r.nx;
    // Near separation the two circular fillets would cross. Shorten their
    // handles smoothly to zero as the opposing normals become antiparallel.
    const minRadius = Math.min(p.radius, r.radius);
    let limit = (minRadius + inset) * Math.abs(cross) / 2;
    if (slide) [p,r,limit] = slide(p,r,limit);
    if (cross > 0) [p, r] = [r, p];
    const angle = Math.atan2(Math.abs(p.nx*r.ny - p.ny*r.nx), p.nx*r.nx + p.ny*r.ny);
    const factor = 4 / 3 * Math.tan(angle / 4);
    const outer = limit ? limit * Math.tanh((q-inset)*factor / limit) : 0;
    // Offset the curved neck as well as the bodies. At a very thin neck
    // clamp the handles so the inset never folds across the centerline.
    const h = inset ? Math.min(outer + inset*factor, 4/3 * limit * minRadius / (minRadius + inset)) : outer;
    const x = p.x - q * p.nx, y = p.y - q * p.ny;
    const u = r.x - q * r.nx, v = r.y - q * r.ny;
    path += (path ? "L" : "M") + x + " " + y;
    path += `C${x-h*p.ny} ${y+h*p.nx} ${u+h*r.ny} ${v-h*r.nx} ${u} ${v}`;
  }
  return path + "Z";
}

/** A parent-local compound SVG path for one nonzero fill or clip. */
export function glassUnion(rects: readonly GlassRect[], spacing: number, inset = 0): string {
  if (!Number.isFinite(spacing) || !Number.isFinite(inset) || inset < 0)
    throw new RangeError("Glass requires finite spacing and a finite nonnegative inset.");
  const shapes = rects.map(rect => shape(rect, inset)).filter(s => s.width > 0 && s.height > 0);
  let path = shapes.map(body).join("");
  if (spacing > 0) {
    // Insetting the bodies increases their gap. Grow the rolling disk by
    // the same inset to keep the inner rim attached to the same neighbors.
    for (let i = 0; i < shapes.length; i++)
      for (let j = i + 1; j < shapes.length; j++)
        path += bridge(shapes[i]!, shapes[j]!, spacing / 2 + inset, inset);
  }
  return path;
}
