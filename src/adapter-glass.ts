import { attachGlassSurface, type GlassSurfaceOptions } from "./backdrop.js";

export function sameGlassOptions(last: GlassSurfaceOptions, options: GlassSurfaceOptions): boolean {
  return last.radius === options.radius && last.cornerStyle === options.cornerStyle &&
    last.tint === options.tint && last.material === options.material && last.content === options.content &&
    last.artwork === options.artwork && last.interactive === options.interactive;
}

/** Keep a single binding for equivalent prop objects, including reactive updates in place. */
export function glassBinding() {
  let active: {
    node: HTMLElement;
    last: GlassSurfaceOptions;
    binding: ReturnType<typeof attachGlassSurface>;
  } | undefined;
  function dispose() {
    active?.binding.dispose();
    active = undefined;
  }
  function update(node: HTMLElement | null, options: GlassSurfaceOptions = {}) {
    if (active && node === active.node && sameGlassOptions(active.last, options)) return;
    dispose();
    if (node) {
      const snapshot = { ...options };
      active = { node, last: snapshot, binding: attachGlassSurface(node, snapshot) };
    }
  }
  return { update, dispose };
}
