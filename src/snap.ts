import { nearestSnapPoint, rubberBand } from "./bounds.js";
import type { DragGestureValue } from "./gesture.js";
import type { MotionBinding } from "./motion.js";
import { attachDragGesture } from "./pointer.js";

export interface SnapDragOptions {
  /** Bind the corresponding translation axis on the element that moves. */
  readonly motion: MotionBinding;
  readonly axis?: "horizontal" | "vertical";
  readonly snapPoints: readonly number[];
  /** Resistance distance in CSS pixels. Defaults to 80. */
  readonly limit?: number;
  /** Zero grabs immediately. Use a positive threshold for shared scroll surfaces. */
  readonly minimumDistance?: number;
  readonly projectionTime?: number;
  /** Called once on release, when the new target has been chosen. */
  readonly onTarget?: (target: number) => void;
}

/**
 * Drive a translation from a handle, carrying the displayed velocity into
 * the release spring. The caller owns the motion binding. Detach before
 * disposing it. A cancelled drag returns to the stop nearest its origin.
 */
export function attachSnapDrag(
  handle: Element & GlobalEventHandlers,
  options: SnapDragOptions,
): () => void {
  const { motion, axis = "horizontal", limit = 80, minimumDistance = 0,
    projectionTime = 0.2, onTarget } = options;
  if (axis !== "horizontal" && axis !== "vertical") throw new RangeError("Invalid drag axis");
  if (!Number.isFinite(limit) || limit <= 0) throw new RangeError("limit must be positive");
  const points = [...options.snapPoints];
  if (!points.length || !points.every(Number.isFinite)) throw new RangeError("Expected finite snap points");
  const min = points.reduce((a, b) => Math.min(a, b));
  const max = points.reduce((a, b) => Math.max(a, b));
  const key = axis === "horizontal" ? "x" : "y";
  let origin: number | undefined;

  function update(drag: DragGestureValue): number {
    origin ??= motion.sample().value;
    // An interrupted spring can already be beyond the last stop. Include
    // that position in the new drag's free interval to avoid compressing
    // the same overshoot twice when the user touches down.
    const state = rubberBand({
      min: Math.min(origin, min), max: Math.max(origin, max), limit,
      position: origin + drag.translation[key], velocity: drag.velocity[key],
    });
    motion.set(state.position, state.velocity);
    return state.position + projectionTime * state.velocity;
  }

  return attachDragGesture(handle, {
    axis: minimumDistance === 0 ? "both" : axis, minimumDistance, projectionTime,
    onChanged: update,
    onEnded(drag) {
      const projected = update(drag);
      const target = nearestSnapPoint(projected, points, motion.sample().velocity);
      origin = undefined;
      void motion.animate(target);
      onTarget?.(target);
    },
    onCancelled(event) {
      if (origin === undefined) return;
      const target = nearestSnapPoint(origin, points);
      origin = undefined;
      if (event) void motion.animate(target, { initialVelocity: 0 });
      else motion.stop();
    },
  });
}
