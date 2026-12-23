// Measured in multiples of the radius. See tools/CornerReference.swift.
export const fullExtent = Math.fround(1.528665);

function mix(low: number, high: number, t: number): number {
  return low + t * (high - low);
}

// Coordinates are distances along the two edges from the corner. Each
// shoulder runs (extent, 0), (c, 0), (b, 0), (x, y). The next handle
// (u, v) belongs to the middle cubic. Reflect the other shoulder about x=y.
function shoulder(extent: number, native: boolean) {
  // Match the native single-precision handles. Keep the actual edge
  // endpoints in double precision so adjacent corners cannot overlap.
  const s = ((native ? Math.fround(extent) : extent) - 1) / (fullExtent - 1);
  if (native) {
    const f = Math.fround;
    return {
      c: f(mix(f(0.96), f(1.08849), s)), b: f(mix(f(0.82), f(0.868407), s)),
      x: f(0.631494), y: f(0.0749114), u: f(0.372824), v: f(0.16906), t: 0,
    };
  }
  // Least-squares fit to SwiftUI normal displacements over 6 × 6 pairs of
  // edge extents. Keep the incoming and outgoing tangent exactly collinear.
  const b = mix(0.81531551, 0.8523383, s);
  const t = mix(1.34062632, 1.21253378, s);
  const x = mix(0.62163109, 0.63754495, s);
  const y = mix(0.07777758, 0.07381278, s);
  return { c: 0, b, x, y, u: x - t * (b - x), v: y * (1 + t), t };
}

type Shoulder = ReturnType<typeof shoulder>;

// Solve equal signed curvature at the join. The middle cubic's first
// derivative is t times the shoulder's last derivative. Its second handle
// is (other.v, other.u). The two edge handles ensure zero edge curvature.
function matchCurvature({ b, x, y, t }: Shoulder, other: Shoulder): number {
  const cross = (b - x) * (other.u - y) - y * (x - other.v);
  return b + cross / (y * t * t);
}

// Local axes run along the incoming and outgoing edges, away from the
// vertex. Sharing the cubic controls keeps clipping and optics in sync.
export type Cubic = readonly [number,number,number,number,number,number,number,number];
export function cornerCubics(from: number, to: number, native: boolean): readonly Cubic[] {
  const a = shoulder(from, native);
  const b = shoulder(to, native);
  if (!native) {
    a.c = matchCurvature(a, b);
    b.c = matchCurvature(b, a);
  }
  return [
    [from, 0, a.c, 0, a.b, 0, a.x, a.y],
    [a.x, a.y, a.u, a.v, b.v, b.u, b.y, b.x],
    [b.y, b.x, 0, b.b, 0, b.c, 0, to],
  ];
}
