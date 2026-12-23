export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Coordinates share one space throughout a drag. Time is in monotonic seconds. */
export interface DragSample extends Point {
  readonly time: number;
}

export type DragAxis = "both" | "horizontal" | "vertical";
export type DragGesturePhase = "idle" | "possible" | "dragging" | "cancelled";

export interface DragGestureOptions {
  /** Distance from the original contact in points. Defaults to 10. */
  readonly minimumDistance?: number;
  /** Test the dominant direction once, at recognition. Both coordinates are preserved. */
  readonly axis?: DragAxis;
  /** Seconds of velocity to add to the current position. Defaults to 0.2. */
  readonly projectionTime?: number;
}

export interface DragGestureValue {
  readonly time: number;
  readonly startLocation: Point;
  readonly location: Point;
  readonly translation: Point;
  /** Estimated in points per second. */
  readonly velocity: Point;
  readonly predictedEndLocation: Point;
  readonly predictedEndTranslation: Point;
}

export type DragGestureResult =
  | { readonly kind: "ended"; readonly value: DragGestureValue }
  | { readonly kind: "tap"; readonly value: DragGestureValue }
  | { readonly kind: "cancelled"; readonly value: DragGestureValue | null };

const historyDuration = 0.1;
// Pointer-up can repeat the previous move's coordinates a frame later.
// Treat up to 20 ms as delivery latency. A longer hold contributes to the fit.
const releaseGracePeriod = 0.02;
const maxSamples = 64;

function validate(sample: DragSample): void {
  if (!Number.isFinite(sample.time) || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) {
    throw new RangeError("A drag sample requires finite x, y, and time.");
  }
}

// Fit position against time with more weight on recent events. Centering on
// the newest event keeps large clock origins out of the regression.
function estimateVelocity(history: readonly DragSample[], latest: DragSample): Point {
  const first = history[0];
  if (!first || latest.time - first.time < 0.001) return { x: 0, y: 0 };

  let weight = 0, t = 0, x = 0, y = 0, tt = 0, tx = 0, ty = 0;
  for (const sample of history) {
    const dt = sample.time - latest.time;
    const dx = sample.x - latest.x;
    const dy = sample.y - latest.y;
    const w = Math.exp(Math.max(-historyDuration, dt) / 0.025);
    weight += w;
    t += w * dt;
    x += w * dx;
    y += w * dy;
    tt += w * dt * dt;
    tx += w * dt * dx;
    ty += w * dt * dy;
  }
  const meanTime = t / weight;
  const variance = tt - meanTime * t;
  return { x: (tx - meanTime * x) / variance, y: (ty - meanTime * y) / variance };
}

/**
 * Recognizes one drag at a time from a stream of samples. Projection is an
 * adjustable linear estimate, independent of Apple's gesture implementation.
 */
export class DragGesture {
  readonly minimumDistance: number;
  readonly axis: DragAxis;
  readonly projectionTime: number;

  #phase: DragGesturePhase = "idle";
  #history: DragSample[] = [];
  #start: Point = { x: 0, y: 0 };
  #last: DragGestureValue | null = null;

  constructor(options: DragGestureOptions = {}) {
    this.minimumDistance = options.minimumDistance ?? 10;
    this.axis = options.axis ?? "both";
    this.projectionTime = options.projectionTime ?? 0.2;
    if (!Number.isFinite(this.minimumDistance) || this.minimumDistance < 0) {
      throw new RangeError("minimumDistance must be finite and nonnegative.");
    }
    if (!Number.isFinite(this.projectionTime) || this.projectionTime < 0) {
      throw new RangeError("projectionTime must be finite and nonnegative.");
    }
    if (!["both", "horizontal", "vertical"].includes(this.axis)) {
      throw new RangeError("axis must be both, horizontal, or vertical.");
    }
  }

  get phase(): DragGesturePhase {
    return this.#phase;
  }

  /** The latest recognized value, or null outside an active drag. */
  get value(): DragGestureValue | null {
    return this.#phase === "dragging" ? this.#last : null;
  }

  /** Replace any existing sequence. A zero-distance, unrestricted drag starts here. */
  begin(sample: DragSample): DragGestureValue | null {
    validate(sample);
    this.#reset();
    this.#phase = "possible";
    this.#start = { x: sample.x, y: sample.y };
    return this.#update(sample);
  }

  /** Returns null for stale samples, pending recognition or a rejected direction. */
  move(sample: DragSample): DragGestureValue | null {
    if (this.#phase !== "possible" && this.#phase !== "dragging") return null;
    validate(sample);
    return this.#update(sample);
  }

  /** Include the release sample so a stationary hold can lose its momentum. */
  end(sample?: DragSample): DragGestureResult {
    const last = this.#last;
    if (sample && last && sample.x === last.location.x && sample.y === last.location.y &&
      sample.time >= last.time && sample.time <= last.time + releaseGracePeriod) {
      this.#last = { ...last, time: sample.time };
    } else if (sample) this.move(sample);
    if (!this.#last || this.#phase === "cancelled") return this.cancel();
    const kind = this.#phase === "dragging" ? "ended" : "tap";
    const value = this.#last;
    this.#reset();
    return { kind, value };
  }

  /** Discard the sequence without interpreting a lost contact as a release. */
  cancel(): DragGestureResult {
    const value = this.value;
    this.#reset();
    return { kind: "cancelled", value };
  }

  #reset(): void {
    this.#phase = "idle";
    this.#history.length = 0;
    this.#last = null;
  }

  #update({ x, y, time }: DragSample): DragGestureValue | null {
    const previous = this.#history.at(-1);
    if (previous && time < previous.time) return null;
    if (time === previous?.time) this.#history.pop();
    const sample = { x, y, time };
    this.#history.push(sample);
    // Retain a pair for sparse streams, even when the last event was long ago.
    while (this.#history.length > maxSamples ||
      (this.#history.length > 2 && this.#history[0]!.time < time - historyDuration)) {
      this.#history.shift();
    }

    const dx = x - this.#start.x;
    const dy = y - this.#start.y;
    if (this.#phase === "possible" && Math.hypot(dx, dy) >= this.minimumDistance) {
      // A directional gesture needs some motion, even with a zero threshold.
      if (this.axis === "both" || dx !== 0 || dy !== 0) {
        const offAxis = this.axis === "horizontal" ? Math.abs(dy) > Math.abs(dx)
          : this.axis === "vertical" && Math.abs(dx) > Math.abs(dy);
        this.#phase = offAxis ? "cancelled" : "dragging";
        if (offAxis) return null;
      }
    }

    const velocity = estimateVelocity(this.#history, sample);
    const px = velocity.x * this.projectionTime;
    const py = velocity.y * this.projectionTime;
    this.#last = {
      time,
      startLocation: { ...this.#start },
      location: { x, y },
      translation: { x: dx, y: dy },
      velocity,
      predictedEndLocation: { x: x + px, y: y + py },
      predictedEndTranslation: { x: dx + px, y: dy + py },
    };
    return this.value;
  }
}
