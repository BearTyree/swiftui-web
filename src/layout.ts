import { springKeyframes } from "./keyframes.js";
import { Spring } from "./spring.js";

const active = new WeakMap<HTMLElement, Animation>();

/**
 * Run a synchronous layout change, then spring retained elements from their
 * previous screen positions. Pass stable, non-nested elements in one viewport.
 * Translated parents are fine. Scaling, rotation and size interpolation are
 * outside this position-only effect. Insertions and removals stay immediate.
 */
export async function animateLayout(
  elements: Iterable<HTMLElement>,
  update: () => void,
  options: { spring?: Spring } = {},
): Promise<void> {
  const items = [...new Set(elements)];
  const view = items.find(item => item.isConnected)?.ownerDocument.defaultView;
  const reduced = view?.matchMedia?.("(prefers-reduced-motion: reduce)");
  const first = new Map<HTMLElement, DOMRect>();
  // Read all presentation positions before cancelling even one animation.
  // A second reorder can therefore start in the middle of the previous one.
  if (!reduced?.matches) {
    for (const element of items) {
      if (!element.isConnected || !element.animate) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width || rect.height) first.set(element, rect);
    }
  }
  update();
  for (const item of items) active.get(item)?.cancel();

  const moves = [];
  let longest = 0;
  for (const [element, before] of first) {
    if (!element.isConnected) continue;
    const after = element.getBoundingClientRect();
    if (!after.width && !after.height) continue;
    const x = before.left - after.left;
    const y = before.top - after.top;
    const distance = Math.hypot(x, y);
    if (distance <= 0.05) continue;
    longest = Math.max(longest, distance);
    moves.push({ element, x, y });
  }
  if (!moves.length) return;

  // Share normalized progress and timing while bounding every path to 0.05px.
  const spring = options.spring ?? Spring.snappy({ duration: 0.35 });
  const { duration, frames } = springKeyframes(spring, { from: 1, to: 0, epsilon: 0.05 / longest });
  const running: Animation[] = [];
  const stop = () => { for (const effect of running) effect.cancel(); };
  reduced?.addEventListener("change", stop);
  try {
    const pending = moves.map(({ element, x, y }) => {
      const effect = element.animate(frames.map(({ offset, value }) => ({
        offset, transform: `translate(${x * value}px, ${y * value}px)`,
      })), { duration: duration * 1000, composite: "add", fill: "backwards" });
      running.push(effect);
      active.set(element, effect);
      const cleanup = () => {
        if (active.get(element) === effect) active.delete(element);
      };
      return effect.finished.then(cleanup, cleanup);
    });
    await Promise.all(pending);
  } catch (error) {
    stop();
    throw error;
  } finally {
    reduced?.removeEventListener("change", stop);
  }
}
