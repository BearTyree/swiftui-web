import { playback, preference } from "./animation-playback.js";
import { springKeyframes } from "./keyframes.js";
import type { MotionResult } from "./motion.js";
import { Spring, type SpringMotion } from "./spring.js";

export interface SymbolTransitionOptions {
  /** Replace springs through a smaller size. Opacity keeps both drawings at full size. */
  type?: "replace" | "opacity";
  spring?: Spring;
  /** Defaults to the owner's live reduced motion preference. */
  accessibilityReduceMotion?: boolean;
}

type State = { value: number; velocity: number };
type Layer = { group: SVGGElement; scale: State; opacity: State };
const running = new WeakMap<HTMLElement, {
  symbol: SVGSVGElement;
  target: SVGGElement;
  sample(): Layer[];
  result: Promise<MotionResult>;
  interrupt(): void;
}>();

const rest = (value: number) => ({ value, velocity: 0 });
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const replacement = Spring.bouncy({ duration: .28, extraBounce: .14 });

function sameDrawing(a: SVGElement, b: SVGElement) {
  return a.childElementCount === b.childElementCount &&
    Array.from(a.children).every((part, i) => part.isEqualNode(b.children[i]!));
}

function copyDrawing(source: SVGElement) {
  const group = source.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
  for (const part of source.children) group.append(part.cloneNode(true));
  group.setAttribute("aria-hidden", "true");
  group.setAttribute("inert", "");
  group.style.pointerEvents = "none";
  for (const part of group.querySelectorAll("[id]")) part.removeAttribute("id");
  return group;
}

function track(spring: Spring, start: State, to: number) {
  const motion: SpringMotion = { from: start.value, initialVelocity: start.velocity, to };
  const curve = springKeyframes(spring, motion);
  return { ...curve, sample: (time: number) => time >= curve.duration
    ? rest(to) : spring.sample({ ...motion, time }) };
}

/**
 * Update the direct SymbolImage child of a control, preserving sibling labels.
 * Pass a new SymbolImage for each state. One SVG owns the accessible name and
 * layout throughout. Equal drawings join any in-flight transition.
 */
export function symbolTransition(
  view: HTMLElement, next: SVGSVGElement, options: SymbolTransitionOptions = {},
): Promise<MotionResult> {
  const current = view.querySelector<SVGSVGElement>(":scope > svg[data-view=SymbolImage]");
  let active = running.get(view);
  if (active && (active.symbol !== current || active.target.parentNode !== current)) {
    active.interrupt();
    active = undefined;
  }
  if (!current) {
    view.prepend(next);
    return Promise.resolve("finished");
  }
  if (current === next || sameDrawing(active?.target ?? current, next)) {
    // Changes to size or accessibility alone should never replay the effect.
    for (const key of ["width", "height", "role", "aria-label", "aria-hidden"]) {
      const value = next.getAttribute(key);
      if (current.getAttribute(key) === value) continue;
      if (value === null) current.removeAttribute(key);
      else current.setAttribute(key, value);
    }
    if (active && options.accessibilityReduceMotion) {
      active.interrupt();
      return Promise.resolve("finished");
    }
    return active?.result ?? Promise.resolve("finished");
  }
  const media = preference(view, options);
  if ((options.accessibilityReduceMotion ?? media?.matches) || !current.isConnected ||
      !current.animate || !current.getClientRects().length) {
    active?.interrupt();
    current.replaceWith(next);
    return Promise.resolve("finished");
  }

  const spring = options.spring ?? replacement;
  // The fade settles without oscillating as the new shape bounces into place.
  const fade = Spring.smooth({ duration: spring.duration * .62 });
  const small = options.type === "opacity" ? 1 : .56;
  const layers = active?.sample() ?? [{ group: copyDrawing(current), opacity: rest(1), scale: rest(1) }];
  const target = view.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "g");
  // On reversal, resume the outgoing drawing in its original stacking order.
  const drawing = next.querySelector("[id]") ? copyDrawing(next) : next;
  const returning = layers.find(layer => sameDrawing(layer.group, drawing));
  if (returning) returning.group = target;
  else layers.push({ group: target, opacity: rest(0), scale: rest(small) });
  const tracks = layers.map(({ group, opacity, scale }) => ({
    group, opacity: track(fade, opacity, group === target ? 1 : 0),
    scale: track(spring, scale, group === target ? 1 : small),
  }));
  const duration = Math.max(...tracks.flatMap(t => [t.opacity.duration, t.scale.duration]));
  active?.interrupt();
  current.replaceWith(next);
  if (!duration) return Promise.resolve("finished");

  target.append(...next.childNodes);
  next.append(...tracks.map(t => t.group));
  const effects: Animation[] = [];
  const cleanup = () => {
    running.delete(view);
    for (const { group } of tracks) {
      if (group.parentNode !== next) continue;
      if (group === target) group.replaceWith(...group.childNodes);
      else group.remove();
    }
  };
  try {
    for (const { group, opacity, scale } of tracks) {
      // Property-specific offsets let both springs share a timeline. Hold each
      // at its final value until the slowest layer has settled.
      group.style.transformOrigin = "center";
      const frames: Keyframe[] = [
        ...opacity.frames.map(({ value, offset }) => ({ opacity: clamp(value), offset: offset * opacity.duration / duration })),
        ...scale.frames.map(({ value, offset }) => ({ transform: `scale(${value})`, offset: offset * scale.duration / duration })),
        { offset: 1, opacity: group === target ? 1 : 0, transform: `scale(${group === target ? 1 : small})` },
      ].sort((a, b) => a.offset - b.offset);
      effects.push(group.animate(frames, { duration: duration * 1000, fill: "both" }));
    }
  } catch (error) {
    for (const effect of effects) effect.cancel();
    cleanup();
    throw error;
  }
  const play = playback(effects, media, cleanup);
  running.set(view, {
    symbol: next, target, ...play,
    sample() {
      return tracks.flatMap(({ group, opacity, scale }, i) => {
        const time = Number(effects[i]!.currentTime ?? 0) / 1000;
        const alpha = opacity.sample(time);
        if (alpha.value <= 0) return [];
        return [{ group: copyDrawing(group), scale: scale.sample(time),
          opacity: alpha.value >= 1 ? rest(1) : alpha }];
      });
    },
  });
  return play.result;
}
