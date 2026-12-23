import { glassBinding } from "../../dist/adapter-glass.js";

/** @typedef {import("./index.js").GlassSurfaceOptions} GlassSurfaceOptions */

/**
 * @param {HTMLElement} element
 * @param {GlassSurfaceOptions} [options]
 */
export function glassEffect(element, options = {}) {
  const binding = glassBinding();
  binding.update(element, options);
  return {
    /** @param {GlassSurfaceOptions} [next] */
    update(next) { binding.update(element, next); },
    destroy: binding.dispose,
  };
}
