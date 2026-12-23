export interface RubberBandOptions {
  /** Unresisted drag coordinate. */
  readonly position: number;
  /** Signed speed of the raw drag in coordinate units per second. Defaults to zero. */
  readonly velocity?: number;
  readonly min: number;
  readonly max: number;
  /** Positive distance approached beyond either bound. Larger values feel softer. */
  readonly limit: number;
}

export interface RubberBandSample {
  readonly position: number;
  readonly velocity: number;
}

/**
 * Apply resistance to the raw drag on one axis. Pass the displayed position
 * and velocity to the release spring as from and initialVelocity.
 * Our curve joins the interval with unit slope and zero curvature.
 */
export function rubberBand({
  position, velocity = 0, min, max, limit,
}: RubberBandOptions): RubberBandSample {
  if (![position, velocity, min, max, limit].every(Number.isFinite) || min > max || limit <= 0) {
    throw new RangeError("Rubber banding requires finite inputs, min <= max and a positive limit.");
  }
  if (position >= min && position <= max) return { position, velocity };

  const edge = position < min ? min : max;
  const distance = Math.abs(position - edge);
  // For overshoot d, f(d) = d / sqrt(1 + (d / limit)^2) and f'(d) = (f(d) / d)^3.
  // Divide the smaller length by the larger to avoid overflow on long drags.
  const shorter = Math.min(distance, limit);
  const ratio = shorter / Math.max(distance, limit);
  const scale = 1 / Math.sqrt(1 + ratio * ratio);
  const slope = (distance > limit ? ratio * scale : scale) ** 3;
  return {
    position: edge + (position < min ? -shorter : shorter) * scale,
    velocity: velocity * slope,
  };
}

/**
 * Choose the closest stop to the projected end coordinate. Resolve ties in
 * the direction of motion, choosing the lower stop when stationary.
 */
export function nearestSnapPoint(
  projectedPosition: number, points: readonly number[], velocity = 0,
): number {
  if (!Number.isFinite(projectedPosition) || !Number.isFinite(velocity) || !points.length) {
    throw new RangeError("Snapping requires a finite projection and velocity and at least one point.");
  }
  let lower = -Infinity, upper = Infinity;
  for (const point of points) {
    if (!Number.isFinite(point)) throw new RangeError("Snap points must be finite.");
    if (point <= projectedPosition) lower = Math.max(lower, point);
    if (point >= projectedPosition) upper = Math.min(upper, point);
  }
  if (lower === -Infinity) return upper;
  if (upper === Infinity) return lower;
  const down = projectedPosition - lower;
  const up = upper - projectedPosition;
  return up < down || (up === down && velocity > 0) ? upper : lower;
}
