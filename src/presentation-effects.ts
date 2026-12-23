import type { AnimationOptions } from "./animation.js";
import { playback, preference } from "./animation-playback.js";
import { springKeyframes } from "./keyframes.js";
import { attachMotion, type MotionBinding, type MotionResult } from "./motion.js";
import { Spring } from "./spring.js";

export interface AppearOptions extends Pick<AnimationOptions, "spring" | "accessibilityReduceMotion"> {
  /** Offset in CSS pixels. Positive enters from below, zero fades in place. */
  readonly distance?: number;
}

const entrances = new WeakMap<HTMLElement, ReturnType<typeof playback>>();

/**
 * Fade and lift a newly visible view. Call after showing it, before paint.
 * A new appearance interrupts the previous entrance on this element.
 * Neither effect changes layout, focus, or the view's inline styles.
 */
export function appear(element: HTMLElement, options: AppearOptions = {}): Promise<MotionResult> {
  const { distance = 12, spring = Spring.smooth({ duration: 0.29 }) } = options;
  if (!Number.isFinite(distance)) throw new RangeError("Appearance distance must be finite");
  const media = preference(element, options);
  entrances.get(element)?.interrupt();
  if ((options.accessibilityReduceMotion ?? media?.matches) || !element.isConnected || !element.animate) {
    return Promise.resolve("finished");
  }
  const { frames, duration } = springKeyframes(spring, { from: 0, to: 1 });
  const opacity = Number(element.ownerDocument.defaultView?.getComputedStyle(element).opacity ?? 1);
  // Keep translation additive so a view with an existing offset stays anchored.
  const timing = { duration: duration * 1000, fill: "both" } as const;
  const effects = [element.animate(frames.map(({ value, offset }) => ({
    offset, opacity: Math.min(1, Math.max(0, value * opacity)),
  })), timing)];
  try {
    if (distance) effects.push(element.animate(frames.map(({ value, offset }) => ({
      offset, translate: `0 ${distance * (1 - value)}px`,
    })), { ...timing, composite: "add" }));
  } catch (error) {
    effects[0]!.cancel();
    throw error;
  }
  const play = playback(effects, media, () => entrances.delete(element));
  entrances.set(element, play);
  return play.result;
}

type Layer = HTMLElement | Iterable<HTMLElement>;

/** Use separate layers inside the dialog, outside the matched destination.
 * The presentation owns their opacity and the content's translate until disposal. */
export interface MatchedPresentationLayers {
  /** Fades in first, behind the matched destination. */
  readonly background?: Layer;
  /** Rises from below and fades in after the destination starts moving. */
  readonly content?: Layer;
  /** Follows the content's opacity without changing position. */
  readonly overlay?: Layer;
  /** Initial content displacement in CSS pixels. Defaults to 95. */
  readonly distance?: number;
}

// One progress sample drives both the cover geometry and all its layers.
// Only direct writes are needed here. No independent springs or layout reads.
export function bindPresentationLayers(
  dialog: HTMLDialogElement, destination: HTMLElement, layers: MatchedPresentationLayers,
) {
  const { distance = 95 } = layers;
  if (!Number.isFinite(distance)) throw new RangeError("Presentation distance must be finite");
  const background: MotionBinding[] = [], foreground: MotionBinding[] = [], offsets: MotionBinding[] = [];
  function bind(target: Layer | undefined, opacity: MotionBinding[], move = false) {
    if (!target) return;
    for (const node of "nodeType" in target ? [target] : target) {
      if (!dialog.contains(node) || node.contains(destination) || destination.contains(node)) {
        throw new TypeError("Use dialog layers separate from the matched destination");
      }
      // The owner observes the motion preference once for the entire group.
      opacity.push(attachMotion(node, { property: "opacity", initialValue: 0, accessibilityReduceMotion: true }));
      if (move && distance) {
        offsets.push(attachMotion(node, { property: "translateY", initialValue: 0, accessibilityReduceMotion: true }));
      }
    }
  }

  const media = layers.content && preference(dialog, {});
  let progress = 0;
  function translate() {
    const y = media?.matches ? 0 : distance * (1 - progress);
    for (const offset of offsets) offset.set(y);
  }
  function set(value: number) {
    progress = value;
    const back = Math.min(value * 1.3, 1);
    const front = Math.max(0, (value - 0.23) / 0.77);
    for (const opacity of background) opacity.set(back);
    for (const opacity of foreground) opacity.set(front);
    translate();
  }
  function dispose() {
    media?.removeEventListener("change", translate);
    for (const binding of [...background, ...foreground, ...offsets]) binding.dispose();
  }

  try {
    bind(layers.background, background);
    bind(layers.content, foreground, true);
    bind(layers.overlay, foreground);
    if (offsets.length) media?.addEventListener("change", translate);
  } catch (error) {
    dispose();
    throw error;
  }
  return { set, dispose };
}
