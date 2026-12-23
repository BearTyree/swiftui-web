import { attachMotion, type MotionResult } from "./motion.js";
import type { PagingOptions } from "./paging.js";
import { Spring } from "./spring.js";

export interface PagerMotionOptions {
  /** Synchronously render the newly selected page and its two neighbors. */
  readonly onStep: (direction: -1 | 1) => void;
  /** Invalidate dependent effects on drag, reset, and spring start and finish. */
  readonly onUpdate?: () => void;
  /** Defaults to a critically damped 0.36-second spring. */
  readonly spring?: Spring;
}

export interface PagerMotion extends Omit<PagingOptions, "wheelOnly"> {
  readonly isAnimating: boolean;
  /** Run a discrete turn. Supply a different update for a jump to a specific page. */
  step(direction: -1 | 1, update?: PagerMotionOptions["onStep"]): Promise<MotionResult>;
  /** Immediately center the current page and discard any pending drag. */
  reset(): void;
  dispose(): void;
}

const clamp = (value: number) => Math.max(-100, Math.min(100, value));

/**
 * Drive a viewport-wide track with its three pages at -100%, 0 and 100%.
 * Pass the result to attachPaging(viewport, pager) or as the paging option
 * of a matched presentation. The caller owns the selection and page content.
 */
export function attachPagerMotion(
  track: HTMLElement,
  { onStep, onUpdate, spring = Spring.smooth({ duration: 0.36 }) }: PagerMotionOptions,
): PagerMotion {
  if (spring.damping <= 0) throw new RangeError("A pager requires a damped spring");
  const slide = attachMotion(track, { property: "translateXPercent", initialValue: 0, spring });
  let origin: number | undefined;
  let disposed = false;

  function settle(direction: -1 | 0 | 1, velocity?: number, update = onStep): Promise<MotionResult> {
    if (disposed) return Promise.resolve("disposed");
    const state = slide.sample();
    origin = undefined;
    if (direction) update(direction);
    // Rebase in the same frame as the content change. The selected neighbor
    // stays exactly where it was when the user lifted their finger.
    const start = clamp(state.value + direction * 100);
    const speed = velocity === undefined ? state.velocity : -velocity * 100;
    // Keep momentum below six pages/s and bound the default spring at both
    // the center and the outside tile so a fast reversal can't expose a gap.
    const distance = Math.abs(start);
    const room = start * speed > 0 ? Math.min(distance, 100 - distance) : distance;
    const limit = Math.min(600, room * (2 * Math.PI / spring.duration));
    slide.set(start, Math.max(-limit, Math.min(limit, speed)));
    const result = slide.animate(0);
    if (onUpdate && slide.isAnimating) {
      void result.then(status => { if (!disposed && status === "finished") onUpdate(); });
    }
    onUpdate?.();
    return result;
  }

  return {
    get isAnimating() { return slide.isAnimating; },
    onDrag(fraction) {
      if (disposed) return;
      // Sample the actual Web Animation clock once, even if playback was paused.
      origin ??= slide.sample().value;
      slide.set(clamp(origin - 100 * fraction));
      onUpdate?.();
    },
    onRelease(direction, velocity) { void settle(direction, velocity); },
    step(direction, update) { return settle(direction, undefined, update); },
    reset() {
      if (disposed) return;
      origin = undefined;
      slide.set(0);
      onUpdate?.();
    },
    dispose() {
      disposed = true;
      slide.dispose();
    },
  };
}
