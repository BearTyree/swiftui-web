import { playback, preference } from "./animation-playback.js";
import { springKeyframes } from "./keyframes.js";
import type { MotionBinding, MotionResult } from "./motion.js";
import { Spring, type SpringPresetOptions } from "./spring.js";
import { appearance, displacement, outgoingLayer, renderer, still, type Box, type Transition } from "./transition.js";
export { Transition, type TransitionEdge } from "./transition.js";

export const Animation = {
  snappy(options?: SpringPresetOptions): AnimationOptions { return { spring: Spring.snappy(options) }; },
  smooth(options?: SpringPresetOptions): AnimationOptions { return { spring: Spring.smooth(options) }; },
  bouncy(options?: SpringPresetOptions): AnimationOptions { return { spring: Spring.bouncy(options) }; },
};

export interface AnimationOptions {
  spring?: Spring;
  /** Keyed views fade by default. False disables presence transitions for the transaction. */
  transition?: Transition | false;
  /** Collect all immediate children by identity, or marked descendants (default). */
  scope?: "children" | "descendants";
  /** By default follow the view's reduced motion preference, including changes during playback. */
  accessibilityReduceMotion?: boolean;
}

export interface AnimationTransaction {
  /** Stage a scalar target for the same commit. The last write to a binding wins. */
  set(binding: MotionBinding, target: number): void;
}

export interface AnimationCapture extends AnimationTransaction {
  /** Start after the framework has committed its DOM changes. Idempotent. */
  commit(options?: Omit<AnimationOptions, "scope">): Promise<MotionResult>;
  /** Discard the capture or release its playing DOM effects. */
  cancel(): void;
}

export interface ContentTransitionOptions extends AnimationOptions {
  /** Numbers roll the changing portion by default. Strings crossfade. */
  type?: "opacity" | "numericText" | "slide";
  /** Direction of travel, inferred from numeric values when omitted. */
  direction?: "up" | "down";
}

type Key = string | HTMLElement;
type Fade = { delta: number; speed: number; to: number };
type Move = { target: Box; delta: Box; speed: Box; end?: Box; fade?: Fade };
type Presentation = { offset: Box; speed: Box; opacity: number | undefined; opacitySpeed: number };
const running = new WeakMap<HTMLElement, { sample(): Presentation; interrupt(): void }>();
const exits = new WeakMap<ParentNode, Map<Key, HTMLElement>>();
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function box(f: (key: keyof Box) => number): Box {
  return { left: f("left"), top: f("top"), width: f("width"), height: f("height") };
}

function magnitude({ left, top, width, height }: Box) {
  return Math.max(Math.abs(left), Math.abs(top), Math.abs(width), Math.abs(height));
}

function collect(container: ParentNode, children: boolean) {
  const result = new Map<Key, HTMLElement>();
  const views = children ? container.children : container.querySelectorAll("[data-animation-id],[data-transition]");
  for (const node of views) {
    const view = node as HTMLElement;
    if (children && (!view.dataset || view.matches(renderer + ",[data-ui-transition-outgoing]"))) continue;
    const key = view.dataset.animationId || view;
    if (result.has(key)) throw new Error("Duplicate data-animation-id: " + key);
    result.set(key, view);
  }
  return result;
}

function bounds(view: HTMLElement) {
  if (!view.isConnected || typeof view.animate !== "function") return;
  const rect = view.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) return rect;
}

// Every displacement is a linear combination of the same spring's unit
// displacement and velocity responses. Share both curves across the group.
function trajectory(moves: Map<HTMLElement, Move>, spring: Spring) {
  let distance = 0, speed = 0;
  for (const move of moves.values()) {
    distance = Math.max(distance, magnitude(move.delta));
    speed = Math.max(speed, magnitude(move.speed));
    // A 0.025 px error budget corresponds to 0.001 on the opacity track.
    if (move.fade) {
      distance = Math.max(distance, Math.abs(move.fade.delta) * 25);
      speed = Math.max(speed, Math.abs(move.fade.speed) * 25);
    }
  }
  const times = new Set<number>();
  let duration = 0;
  for (const [from, initialVelocity] of [[distance, 0], [0, speed]] as const) {
    const curve = springKeyframes(spring, { from, to: 0, initialVelocity, epsilon: 0.025 });
    duration = Math.max(duration, curve.duration);
    for (const frame of curve.frames) times.add(frame.offset * curve.duration);
  }
  const frames = [...times].sort((a, b) => a - b).map(time => ({
    offset: duration ? time / duration : 1,
    position: time === duration ? 0 : spring.value({ from: 1, to: 0, time }),
    impulse: time === duration ? 0 : spring.value({ from: 0, to: 0, initialVelocity: 1, time }),
  }));
  return { frames, duration };
}

function transform(move: Move, parent: Move | undefined, position: number, impulse: number) {
  const offset = (m: Move, key: keyof Box) => (m.end?.[key] ?? 0) + m.delta[key] * position + m.speed[key] * impulse;
  const scale = (m: Move, key: "width" | "height") => Math.max(0.001, 1 + offset(m, key) / m.target[key]);
  const sx = parent ? scale(parent, "width") : 1;
  const sy = parent ? scale(parent, "height") : 1;
  // Corrections are in the nearest matched ancestor's coordinates. A
  // descendant following the same move must not travel twice as far.
  function local(key: "left" | "top", s: number) {
    const inherited = parent ? offset(parent, key) + (move.target[key] - parent.target[key]) * (s - 1) : 0;
    return (offset(move, key) - inherited) / s;
  }
  return `translate(${local("left", sx)}px, ${local("top", sy)}px) scale(${scale(move, "width") / sx}, ${scale(move, "height") / sy})`;
}

function playMove(view: HTMLElement, move: Move, parent: Move | undefined, curve: ReturnType<typeof trajectory>,
                  spring: Spring, media: MediaQueryList | undefined, cleanup: () => void) {
  // A retained sample can differ from WAAPI's interpolated frame by the
  // trajectory tolerance. Don't start an effect just to move that fraction.
  const moving = (m?: Move) => m && (magnitude(m.delta) > .025 || magnitude(m.speed) || m.end);
  const geometry = moving(move) || moving(parent);
  const { frames, duration } = curve;
  const { fade } = move;
  if (!duration || (!geometry && !(fade && (Math.abs(fade.delta) > .001 || fade.speed)))) return;
  const effect = view.animate(frames.map(({ offset, position, impulse }) => ({
    offset,
    ...(geometry ? { transformOrigin: "0 0", transform: transform(move, parent, position, impulse) } : {}),
    ...(fade ? { opacity: clamp(fade.to + fade.delta * position + fade.speed * impulse) } : {}),
  })), { duration: duration * 1000, fill: "both" });
  const play = playback([effect], media, () => { running.delete(view); cleanup(); });
  running.set(view, {
    interrupt: play.interrupt,
    sample() {
      const time = Number(effect.currentTime ?? 0) / 1000;
      if (time >= duration || effect.playState === "idle") {
        return { offset: move.end ?? still, speed: still, opacity: fade?.to, opacitySpeed: 0 };
      }
      const sample = (from: number, initialVelocity: number) => spring.sample({ time, from, to: 0, initialVelocity });
      const position = sample(1, 0), impulse = sample(0, 1);
      const alpha = fade && sample(fade.delta, fade.speed);
      const opacity = fade && alpha && clamp(fade.to + alpha.value);
      return {
        offset: box(k => (move.end?.[k] ?? 0) + move.delta[k] * position.value + move.speed[k] * impulse.value),
        speed: box(k => move.delta[k] * position.velocity + move.speed[k] * impulse.velocity),
        opacity, opacitySpeed: alpha && opacity && opacity < 1 ? alpha.velocity : 0,
      };
    },
  });
  return play;
}

function snapshot(view: HTMLElement, presence: boolean) {
  const rect = bounds(view);
  if (!rect) return;
  const active = running.get(view);
  const start = active?.sample();
  const style = presence ? appearance(view) : undefined;
  return {
    style, transition: view.dataset.transition as Transition | undefined,
    parent: view.parentElement,
    // A framework can capture the list many frames before its next commit.
    // Advance the measured presentation on the actual animation timeline.
    read(dx = 0, dy = 0) {
      const current = active?.sample();
      const base = box(k => rect[k] + (k === "left" ? dx : k === "top" ? dy : 0));
      return {
        rect: current && start ? box(k => base[k] + (current.offset[k] - start.offset[k])) : base,
        rest: start ? box(k => base[k] - start.offset[k]) : base,
        speed: current?.speed ?? still, opacity: current?.opacity ?? style?.opacity,
        opacitySpeed: current?.opacitySpeed ?? 0, fading: current?.opacity !== undefined && running.get(view) === active,
      };
    },
  };
}

type Snapshot = NonNullable<ReturnType<typeof snapshot>>;
function childOrigin(root: ParentNode | undefined) {
  if (root && "getBoundingClientRect" in root) {
    const host = root as HTMLElement;
    const rect = host.getBoundingClientRect();
    return { x: rect.left - host.scrollLeft, y: rect.top - host.scrollTop };
  }
  return { x: 0, y: 0 };
}

function hasAncestor(parent: HTMLElement | null, nodes: Set<HTMLElement>) {
  for (let p = parent; p; p = p.parentElement) if (nodes.has(p)) return true;
  return false;
}

/**
 * Take the before measurement now. Call commit after a framework render,
 * before paint. No layers are added and no animations are stopped by capture.
 */
export function captureAnimation(
  scope: ParentNode | Iterable<HTMLElement>, options: AnimationOptions = {},
): AnimationCapture {
  const children = options.scope === "children";
  const root = "querySelectorAll" in scope ? scope : undefined;
  const items = "querySelectorAll" in scope ? collect(scope, children) : new Map(Array.from(scope, el => [el, el] as const));
  const first = items.values().next().value;
  const media = preference(first ?? root, options);
  const reduced = options.accessibilityReduceMotion ?? media?.matches;
  const enabled = (key: Key, view: HTMLElement) =>
    !!root && (children || typeof key === "string" || view.dataset.transition !== undefined);
  const origin = childOrigin(!reduced && children ? root : undefined);
  const before = new Map<Key, Snapshot>();
  if (!reduced) for (const [key, view] of items) {
    const prior = snapshot(view, enabled(key, view));
    if (prior) before.set(key, prior);
  }
  const targets = new Map<MotionBinding, number>();
  const rollback: (() => void)[] = [];
  let result: Promise<MotionResult> | undefined;
  function cancel() {
    for (const interrupt of rollback.splice(0)) interrupt();
    result ??= Promise.resolve("interrupted");
    before.clear();
    targets.clear();
  }

  async function commit(settings: AnimationOptions): Promise<MotionResult> {
    const spring = settings.spring ?? Spring.snappy({ duration: 0.35 });
    if (!spring.damping) throw new RangeError("Animation requires a damped spring");
    const policy = settings.accessibilityReduceMotion === undefined ? media ?? preference(first ?? root, settings) : undefined;
    const skip = reduced || root?.isConnected === false || (settings.accessibilityReduceMotion ?? policy?.matches);
    const next = root ? collect(root, children) : items;
    const pending: Promise<MotionResult>[] = [];
    const outgoing = (root && exits.get(root)) ?? new Map<Key, HTMLElement>();
    const moves = new Map<HTMLElement, Move>();
    const layers = new Map<HTMLElement, { key: Key; host: ParentNode }>();
    const now = childOrigin(!skip && children ? root : undefined);
    const previous = new Map<Key, ReturnType<Snapshot["read"]>>();
    if (!skip) for (const [key, prior] of before) previous.set(key, prior.read(now.x - origin.x, now.y - origin.y));
    const transition = (kind?: Transition) => settings.transition === false ? "identity" : kind || settings.transition || "opacity";
    for (const [key, layer] of outgoing) {
      const view = next.get(key);
      if (view || skip || settings.transition === false) {
        if (!skip && view && transition(view.dataset.transition as Transition | undefined) !== "identity") {
          const returning = snapshot(layer, true);
          if (returning) previous.set(key, returning.read());
        }
        running.get(layer)?.interrupt();
      }
    }
    for (const view of items.values()) running.get(view)?.interrupt();
    for (const view of next.values()) running.get(view)?.interrupt();

    const inserted = new Set<HTMLElement>(), removed = new Set<HTMLElement>();
    if (!skip) for (const [key, view] of next) {
      const prior = previous.get(key);
      const kind = transition(view.dataset.transition as Transition | undefined);
      if (!prior && (items.has(key) || !enabled(key, view) || kind === "identity" || hasAncestor(view.parentElement, inserted))) continue;
      const target = bounds(view);
      if (!target) continue;
      const style = !prior || prior.fading ? appearance(view) : undefined;
      const move: Move = {
        target, delta: prior ? box(k => prior.rect[k] - target[k]) : displacement(kind, target, style!.rtl),
        speed: prior?.speed ?? still,
      };
      if (style) {
        move.fade = { delta: (prior?.opacity ?? 0) - style.opacity, speed: prior?.opacitySpeed ?? 0, to: style.opacity };
      }
      if (!prior) inserted.add(view);
      moves.set(view, move);
    }
    if (!skip) for (const [key, prior] of before) {
      const view = items.get(key)!;
      const kind = transition(prior.transition);
      if (next.has(key) || outgoing.has(key) || view.isConnected || !prior.style ||
          kind === "identity" || hasAncestor(prior.parent, removed)) continue;
      const { rect, rest, speed, opacity, opacitySpeed } = previous.get(key)!;
      const layer = outgoingLayer(view, rest, prior.style);
      if (!layer) continue;
      const end = displacement(kind, rest, prior.style.rtl);
      removed.add(view);
      layers.set(layer, { key, host: prior.style.host });
      moves.set(layer, {
        target: rest, end, delta: box(k => rect[k] - rest[k] - end[k]), speed,
        fade: { delta: opacity ?? 1, speed: opacitySpeed, to: 0 },
      });
    }

    try {
      const curve = trajectory(moves, spring);
      for (const [view, move] of moves) {
        let parent: Move | undefined;
        // New children should ride along with a moving parent. Only matched
        // children have a previous viewport position to compensate for.
        if (!inserted.has(view)) {
          for (let p = view.parentElement; p && !parent; p = p.parentElement) parent = moves.get(p);
        }
        const layer = layers.get(view);
        const cleanup = () => {
          if (!layer) return;
          outgoing.delete(layer.key);
          view.remove();
        };
        if (layer && root) {
          exits.set(root, outgoing);
          outgoing.set(layer.key, view);
          layer.host.append(view);
        }
        let play;
        try { play = playMove(view, move, parent, curve, spring, policy, cleanup); }
        catch (error) { cleanup(); throw error; }
        if (play) {
          pending.push(play.result);
          rollback.push(play.interrupt);
        } else cleanup();
      }
      for (const [binding, value] of targets) {
        if (skip) binding.set(value);
        else pending.push(binding.animate(value, { spring }));
      }
      const results = await Promise.all(pending);
      return results.find(value => value !== "finished") ?? "finished";
    } catch (error) {
      cancel();
      throw error;
    } finally {
      rollback.length = 0;
      before.clear();
      targets.clear();
    }
  }

  return {
    set(binding, target) {
      if (!Number.isFinite(target)) throw new RangeError("Animation targets must be finite");
      targets.set(binding, target);
    },
    commit(overrides) { return result ??= commit({ ...options, ...overrides }); },
    cancel,
  };
}

/**
 * Spring changes to marked descendants. A stable data-animation-id matches a
 * view across renders, while an empty ID or explicit iterable matches by node.
 * Keyed insertions and removals fade by default. Use data-transition to
 * override this per view, or transition: false for layout changes only.
 * Keep independent transforms on inner wrappers. Commit DOM changes inside
 * update, or use captureAnimation for a deferred framework render.
 */
export async function withAnimation(
  scope: ParentNode | Iterable<HTMLElement>,
  update: (transaction: AnimationTransaction) => void,
  options: AnimationOptions = {},
): Promise<MotionResult> {
  if (options.spring && !options.spring.damping) throw new RangeError("Animation requires a damped spring");
  const capture = captureAnimation(scope, options);
  update(capture);
  return capture.commit();
}

const textEffects = new WeakMap<HTMLElement, {
  text: string;
  wrapper: HTMLElement;
  result: Promise<MotionResult>;
  interrupt(): void;
}>();

/**
 * Replace a plain-text label. Its new value is accessible immediately, with
 * an aria-hidden outgoing layer that occupies no layout space. An equal
 * value joins the running transition. Repeated changes supersede old layers.
 * Use a dedicated text-only element, never a container of interactive views.
 */
export function contentTransition(
  element: HTMLElement, next: string | number, options: ContentTransitionOptions = {},
): Promise<MotionResult> {
  let active = textEffects.get(element);
  // A framework may have committed a new text node between calls.
  if (active && active.wrapper.parentElement !== element) {
    active.interrupt();
    active = undefined;
  }
  const text = String(next);
  const old = active?.text ?? element.textContent ?? "";
  if (old === text) return active?.result ?? Promise.resolve("finished");
  const media = preference(element, options);
  if ((options.accessibilityReduceMotion ?? media?.matches) || !element.isConnected ||
      !element.animate || !old || !text) {
    active?.interrupt();
    element.textContent = text;
    return Promise.resolve("finished");
  }
  const type = options.type ?? (typeof next === "number" ? "numericText" : "opacity");
  const direction = options.direction ?? (Number(text) < Number(old) ? "down" : "up");
  const travel = type === "opacity" ? 0 : direction === "down" ? -0.6 : 0.6;
  const { frames, duration } = springKeyframes(options.spring ?? Spring.smooth({ duration: 0.24 }), { from: 0, to: 1 });
  let start = 0, end = text.length;
  if (type === "numericText" && old.length === text.length && /^[\d:.,+% −-]+$/.test(old + text)) {
    while (old[start] === text[start]) ++start;
    while (old[end - 1] === text[end - 1]) --end;
  }
  const doc = element.ownerDocument;
  const wrapper = doc.createElement("span");
  const stack = doc.createElement("span");
  const incoming = doc.createElement("span"), outgoing = doc.createElement("span");
  stack.style.cssText = "display:inline-grid;position:relative";
  outgoing.style.cssText = "position:absolute;inset:0;white-space:nowrap;pointer-events:none";
  outgoing.setAttribute("aria-hidden", "true");
  // Shadow text keeps the host's textContent equal to its logical value.
  (outgoing.attachShadow?.({ mode: "closed" }) ?? outgoing).textContent = old.slice(start, old.length === text.length ? end : undefined);
  incoming.textContent = text.slice(start, end);
  stack.append(outgoing, incoming);
  wrapper.append(text.slice(0, start), stack, text.slice(end));
  active?.interrupt();
  element.replaceChildren(wrapper);
  const effects: Animation[] = [];
  const cleanup = () => {
    textEffects.delete(element);
    if (wrapper.parentElement === element) wrapper.replaceWith(text);
  };
  try {
    for (const layer of [incoming, outgoing]) {
      effects.push(layer.animate(frames.map(({ offset, value }) => ({
        offset,
        opacity: Math.min(1, Math.max(0, layer === incoming ? value : 1 - value)),
        transform: `translateY(${travel * (layer === incoming ? 1 - value : -value)}em)`,
      })), { duration: duration * 1000, fill: "both" }));
    }
  } catch (error) {
    for (const effect of effects) effect.cancel();
    cleanup();
    throw error;
  }
  const play = playback(effects, media, cleanup);
  textEffects.set(element, { text, wrapper, ...play });
  return play.result;
}
