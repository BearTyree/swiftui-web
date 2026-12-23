import type { MotionResult } from "./motion.js";
import { Spring } from "./spring.js";

export interface InteractiveTransitionOptions {
  initialValue?: number;
  spring?: Spring;
  /** Omit to track the system preference, even while settling. */
  accessibilityReduceMotion?: boolean;
}

export interface InteractiveTransition {
  /** Last value drawn, including spring overshoot. */
  readonly value: number;
  readonly isAnimating: boolean;
  /** Direct manipulation. Velocity is signed, in value units per second. */
  set(value: number, velocity?: number): void;
  /** Inherit the last drawn velocity unless explicitly overridden. */
  animate(target: number, options?: { initialVelocity?: number }): Promise<MotionResult>;
  /** Freeze the last drawn frame and remove momentum. */
  stop(): void;
  dispose(): void;
}

function finite(value: number) {
  if (!Number.isFinite(value)) throw new RangeError("Transition values must be finite");
  return value;
}

/**
 * Share one spring sample across views, canvases and gesture-driven effects.
 * Calls update immediately, on each set and on settling frames. Progress is
 * usually 0 to 1 but isn't clamped. Clamp individual effects such as opacity.
 */
export function interactiveTransition(
  update: (value: number) => void,
  { initialValue = 0, spring = Spring.smooth(), accessibilityReduceMotion }: InteractiveTransitionOptions = {},
): InteractiveTransition {
  if (spring.damping <= 0) throw new RangeError("A transition requires a damped spring");
  const media = accessibilityReduceMotion === undefined
    ? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") : undefined;
  let value = finite(initialValue), velocity = 0, disposed = false;
  let run: { id: number; resolve(result: MotionResult): void; finish(): void } | undefined;

  function interrupt(reason: MotionResult) {
    if (!run) return;
    cancelAnimationFrame(run.id);
    run.resolve(reason);
    run = undefined;
  }

  function write(next: number, speed: number) {
    value = next;
    velocity = speed;
    update(next);
  }

  function set(next: number, speed = 0) {
    if (disposed) return;
    finite(next);
    finite(speed);
    interrupt("interrupted");
    write(next, speed);
  }

  function animate(to: number, options: { initialVelocity?: number } = {}): Promise<MotionResult> {
    if (disposed) return Promise.resolve("disposed");
    const motion = { from: value, to: finite(to), initialVelocity: finite(options.initialVelocity ?? velocity) };
    // At normalized progress this bounds the final snap to 0.1px over 1000px.
    const duration = (accessibilityReduceMotion ?? media?.matches) || !globalThis.requestAnimationFrame
      ? 0 : spring.settlingDuration({ ...motion, epsilon: 0.0001 }) * 1000;
    if (!Number.isFinite(duration)) throw new RangeError("Transition must settle in finite time");
    if (!duration) {
      set(to);
      return Promise.resolve("finished");
    }

    const start = performance.now();
    return new Promise((resolve, reject) => {
      function draw(now: number) {
        if (run !== active) return;
        try {
          const elapsed = Math.max(0, now - start);
          if (elapsed >= duration) {
            run = undefined;
            write(to, 0);
            resolve("finished");
            return;
          }
          const sample = spring.sample({ ...motion, time: elapsed / 1000 });
          write(finite(sample.value), finite(sample.velocity));
          // update may itself retarget, interrupt or dispose the transition.
          if (run === active) active.id = requestAnimationFrame(draw);
        } catch (error) {
          if (run === active) run = undefined;
          reject(error);
        }
      }
      const active = {
        id: requestAnimationFrame(draw), resolve,
        finish() {
          cancelAnimationFrame(active.id);
          draw(Infinity);
        },
      };
      interrupt("interrupted");
      velocity = motion.initialVelocity;
      run = active;
    });
  }

  function changed() {
    if (media?.matches) run?.finish();
  }

  update(value);
  media?.addEventListener("change", changed);
  return {
    get value() { return value; },
    get isAnimating() { return !!run; },
    set, animate,
    stop() {
      interrupt("interrupted");
      velocity = 0;
    },
    dispose() {
      disposed = true;
      interrupt("disposed");
      media?.removeEventListener("change", changed);
    },
  };
}
