import type { Spring } from "./spring.js";

export interface SpringKeyframeOptions {
  readonly from: number;
  readonly to: number;
  /** Value units per second. Defaults to zero. */
  readonly initialVelocity?: number;
  /** Absolute tolerance for both linear interpolation and settling. Defaults to 0.001. */
  readonly epsilon?: number;
}

export interface SpringKeyframe {
  readonly offset: number;
  readonly value: number;
}

export interface SpringKeyframes {
  /** Seconds. Multiply by 1000 for Element.animate(). */
  readonly duration: number;
  readonly frames: readonly SpringKeyframe[];
}

const maxFrames = 16_384;

/**
 * Sample an unclamped scalar spring for linear interpolation between offsets.
 * Throws for nonsettling motion or if the tolerance needs more than 16,384 frames.
 */
export function springKeyframes(
  spring: Spring,
  { from, to, initialVelocity = 0, epsilon = 0.001 }: SpringKeyframeOptions,
): SpringKeyframes {
  if (![from, to, initialVelocity, epsilon].every(Number.isFinite) || epsilon <= 0) {
    throw new RangeError("Keyframes require finite inputs and a positive epsilon.");
  }
  const motion = { from, to, initialVelocity };
  const duration = spring.settlingDuration({ ...motion, epsilon });
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError("Keyframes require a finite settling duration.");
  }

  const frames: SpringKeyframe[] = [{ offset: 0, value: from }];
  const omega = Math.sqrt(spring.stiffness / spring.mass);
  const drag = spring.damping / spring.mass;
  const factor = Math.min(1, omega / drag);
  const scale = Math.sqrt(8) * Math.sqrt(epsilon);
  let time = 0, offset = 0;
  while (time < duration) {
    const { value, velocity, acceleration } = spring.sample({ ...motion, time });
    // Velocity obeys the same spring equation, so E = hypot(a, ωv) never
    // increases. This bounds |a| even across complete oscillations. For high
    // drag, a' = -drag*a - ω²v also keeps |a| below max(|a₀|, ωE/drag).
    const energy = Math.hypot(acceleration, omega * velocity);
    const bound = Math.max(Math.abs(acceleration), factor * energy);
    if (!Number.isFinite(bound) || !Number.isFinite(value)) {
      throw new RangeError("Spring samples must be finite.");
    }
    if (time > 0) frames.push({ offset, value });

    // The maximum linear interpolation error on a step h is bound*h²/8.
    // Halve h on the final interval to allow snapping its endpoint by epsilon.
    // At fraction u the combined error is then at most ε[u(1-u) + u].
    const step = scale / Math.sqrt(bound);
    const remaining = duration - time;
    if (remaining <= step / 2) break;
    if (frames.length >= maxFrames - 1) {
      throw new RangeError("Too many spring keyframes. Increase epsilon or damping.");
    }
    time += remaining <= step ? remaining / 2 : step;
    const nextOffset = time / duration;
    if (!(nextOffset > offset && nextOffset < 1)) {
      throw new RangeError("The requested keyframe spacing exceeds numeric precision.");
    }
    offset = nextOffset;
  }
  frames.push({ offset: 1, value: to });
  return { duration, frames };
}
