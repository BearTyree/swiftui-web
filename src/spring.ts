export type SpringOptions =
  | { duration?: number; bounce?: number }
  | { mass?: number; stiffness: number; damping: number };

export interface SpringPresetOptions {
  duration?: number;
  extraBounce?: number;
}

export interface SpringMotion {
  from: number;
  to: number;
  /** Signed units per second, in the same coordinate system as from and to. */
  initialVelocity?: number;
}

export interface SpringSampleInput extends SpringMotion {
  time: number;
}

export interface SpringSample {
  value: number;
  velocity: number;
  acceleration: number;
}

function finite(name: string, value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
}

function positive(name: string, value: number): number {
  if (finite(name, value) <= 0) throw new RangeError(`${name} must be positive`);
  return value;
}

function displacement(from: number, to: number): number {
  return finite("displacement", finite("from", from) - finite("to", to));
}

/**
 * Scalar damped harmonic oscillator. Times are in seconds. SwiftUI's
 * perceptual duration is one undamped period, so motion can outlast it.
 *
 * Physical inputs retain overdamping (SwiftUI's allowOverDamping: true).
 * For negative bounce SwiftUI on macOS 27.2 reports a different stiffness
 * and adds (to - from) to velocity after t=0. Here stiffness is the actual
 * coefficient in the equation and velocity is the derivative of value.
 */
export class Spring {
  readonly mass: number;
  readonly stiffness: number;
  readonly damping: number;
  readonly duration: number;
  readonly bounce: number;

  readonly #omega: number;
  readonly #decay: number;
  readonly #frequency: number;

  constructor(options: SpringOptions = {}) {
    if ("stiffness" in options) {
      if ("duration" in options || "bounce" in options) {
        throw new TypeError("Use either physical or duration/bounce parameters");
      }
      this.mass = positive("mass", options.mass ?? 1);
      this.stiffness = positive("stiffness", options.stiffness);
      this.damping = finite("damping", options.damping);
      if (this.damping < 0) throw new RangeError("damping must be nonnegative");
      this.#omega = Math.sqrt(positive("stiffness/mass", this.stiffness / this.mass));
      this.#decay = finite("decay", this.damping / this.mass / 2);
      const ratio = this.#decay / this.#omega;
      this.duration = 2 * Math.PI / this.#omega;
      this.bounce = ratio > 1 ? 1 / ratio - 1 : 1 - ratio;
    } else {
      if ("mass" in options || "damping" in options) {
        throw new TypeError("Physical springs require stiffness and damping");
      }
      this.duration = positive("duration", options.duration ?? 0.5);
      this.bounce = finite("bounce", options.bounce ?? 0);
      if (this.bounce <= -1 || this.bounce > 1) {
        throw new RangeError("bounce must be greater than -1 and at most 1");
      }
      const ratio = this.bounce < 0 ? 1 / (1 + this.bounce) : 1 - this.bounce;
      this.#omega = 2 * Math.PI / this.duration;
      this.#decay = this.#omega * ratio;
      this.mass = 1;
      this.stiffness = positive("stiffness", this.#omega ** 2);
      this.damping = finite("damping", 2 * this.#decay);
    }
    // Factor the difference of squares to retain precision near critical damping.
    this.#frequency = Math.sqrt(Math.abs(this.#omega - this.#decay))
      * Math.sqrt(this.#omega + this.#decay);
  }

  static smooth({ duration = 0.5, extraBounce = 0 }: SpringPresetOptions = {}): Spring {
    return new Spring({ duration, bounce: extraBounce });
  }

  static snappy({ duration = 0.5, extraBounce = 0 }: SpringPresetOptions = {}): Spring {
    return new Spring({ duration, bounce: 0.15 + extraBounce });
  }

  static bouncy({ duration = 0.5, extraBounce = 0 }: SpringPresetOptions = {}): Spring {
    return new Spring({ duration, bounce: 0.3 + extraBounce });
  }

  // Solve x'' + 2·decay·x' + ω²·x = 0 relative to the target.
  #solve(x: number, v: number, t: number) {
    const a = this.#decay;
    const b = this.#frequency;
    const k = this.stiffness / this.mass;
    if (t <= 0 || (x === 0 && v === 0)) {
      return { offset: x, velocity: v, acceleration: 0 - k * x - 2 * a * v };
    }
    if (a > this.#omega) {
      // Both modes decay. Avoid cosh overflow and subtraction of nearly
      // equal rates or exponentials in heavily or barely overdamped motion.
      const fast = a + b;
      const slow = k / fast;
      const slowExp = Math.exp(-slow * t);
      const fastExp = Math.exp(-fast * t);
      const s = slowExp * -Math.expm1(-2 * b * t) / (2 * b);
      const offset = x * slowExp + (v + slow * x) * s;
      const velocity = v * fastExp - (k * x + slow * v) * s;
      // v(t) + slow·x(t) is a pure fast mode, even when the slow
      // acceleration is too small to recover by subtracting forces.
      const acceleration = -slow * velocity - fast * (v + slow * x) * fastExp;
      return { offset, velocity, acceleration };
    }

    const envelope = Math.exp(-a * t);
    if (envelope === 0) return { offset: 0, velocity: 0, acceleration: 0 };
    let angle = b * t;
    if (!Number.isFinite(angle)) angle = b * (t % (2 * Math.PI / b));
    const c = envelope * Math.cos(angle);
    // The critical limit of sin(bt)/b is t.
    const s = envelope * (b === 0 ? t : Math.sin(angle) / b);
    const offset = x * (c + a * s) + v * s;
    const velocity = v * (c - a * s) - k * x * s;
    return { offset, velocity, acceleration: -k * offset - 2 * a * velocity };
  }

  sample({ from, to, initialVelocity = 0, time }: SpringSampleInput): SpringSample {
    const x = displacement(from, to);
    finite("initialVelocity", initialVelocity);
    finite("time", time);
    const { offset, velocity, acceleration } = this.#solve(x, initialVelocity, time);
    return { value: time <= 0 ? from : to + offset, velocity, acceleration };
  }

  value(input: SpringSampleInput): number {
    return this.sample(input).value;
  }

  velocity(input: SpringSampleInput): number {
    return this.sample(input).velocity;
  }

  /**
   * Earliest time the energy bound on all future displacement falls to
   * epsilon (absolute units). An undamped spring can return Infinity.
   * This uses continuous time instead of SwiftUI's settling estimate.
   */
  settlingDuration({
    from, to, initialVelocity = 0, epsilon = 0.001,
  }: SpringMotion & { epsilon?: number }): number {
    const x = displacement(from, to);
    finite("initialVelocity", initialVelocity);
    positive("epsilon", epsilon);
    if (Math.hypot(x, initialVelocity / this.#omega) <= epsilon) return 0;
    if (this.#decay === 0) return Infinity;

    // x² + (v/ω)² is proportional to mechanical energy. It decreases
    // monotonically, even when x crosses the target at high speed.
    const settled = (time: number) => {
      const { offset, velocity } = this.#solve(x, initialVelocity, time);
      return Math.hypot(offset, velocity / this.#omega) <= epsilon;
    };
    let low = 0;
    let high = this.duration;
    while (!settled(high)) {
      low = high;
      high *= 2;
      if (!Number.isFinite(high)) return Infinity;
    }
    // The natural period can be many orders of magnitude above the
    // crossing time for fast, overdamped releases. Bisect to adjacent floats.
    while (true) {
      const mid = low + (high - low) / 2;
      if (mid === high || mid === low) return high;
      if (settled(mid)) high = mid;
      else low = mid;
    }
  }
}
