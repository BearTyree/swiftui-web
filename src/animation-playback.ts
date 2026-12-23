import type { MotionResult } from "./motion.js";

export const preference = (element: Node | undefined, options: {accessibilityReduceMotion?: boolean}) =>
  options.accessibilityReduceMotion === undefined
    ? (element?.ownerDocument ?? element as Document | undefined)?.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")
    : undefined;

// A cancellation in a pair of text effects must release both layers. Clear
// callbacks before cancelling to ignore already queued timeline events.
export function playback(effects: Animation[], media: MediaQueryList | undefined, cleanup: () => void) {
  let resolve: (result: MotionResult) => void;
  const result = new Promise<MotionResult>(done => { resolve = done; });
  let live = true;
  function end(reason: MotionResult) {
    if (!live) return;
    live = false;
    media?.removeEventListener("change", finish);
    for (const effect of effects) {
      effect.onfinish = effect.oncancel = null;
      effect.cancel();
    }
    cleanup();
    resolve(reason);
  }
  const finish = () => end("finished");
  const interrupt = () => end("interrupted");
  for (const effect of effects) {
    effect.onfinish = finish;
    effect.oncancel = interrupt;
  }
  media?.addEventListener("change", finish);
  return { result, interrupt };
}
