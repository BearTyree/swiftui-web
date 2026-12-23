import { attachMotion } from "../../dist/motion.js";

/** @typedef {import("./index.js").MotionProps} MotionProps */

/**
 * Svelte action. Mount immediately, then retarget the current spring as value changes.
 * @param {HTMLElement} element
 * @param {MotionProps} options
 */
export function motion(element, options) {
  /** @param {MotionProps} target */
  function bind({ value, spring, ...settings }) {
    // Keep the engine default when the caller removes a custom spring.
    return attachMotion(element, { ...settings, initialValue: value });
  }

  let previous = { ...options };
  let binding = bind(previous);
  return {
    /** @param {MotionProps} next */
    update(next) {
      if (next.property !== previous.property || next.epsilon !== previous.epsilon ||
          next.accessibilityReduceMotion !== previous.accessibilityReduceMotion) {
        // The two translation axes own the same CSS property.
        binding.dispose();
        binding = bind(next);
      } else if (next.value !== previous.value) {
        void binding.animate(next.value, next);
      }
      // $state objects may mutate in place.
      previous = { ...next };
    },
    destroy() { binding.dispose(); },
  };
}
