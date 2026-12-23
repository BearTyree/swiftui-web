import { Spring, type SpringSample } from "./spring.js";
import { springKeyframes, type SpringKeyframe } from "./keyframes.js";
import { transitionClip } from "./transition-clip.js";
import { cornerRadiiOf } from "./matched-corners.js";
import type { RectangleCornerRadii } from "./geometry.js";

/** One scalar channel per CSS property. Both translation axes share CSS translate. */
export type MotionProperty = "translateX" | "translateXPercent" | "translateY" | "scale" | "rotate" | "opacity" | "height";
export interface MotionOptions {
  property: MotionProperty;
  initialValue: number;
  spring?: Spring;
  /** Error budget in CSS px, degrees, or unitless values. */
  epsilon?: number;
  /** When omitted, follow prefers-reduced-motion, including changes during playback. */
  accessibilityReduceMotion?: boolean;
}
export interface MotionTarget {
  spring?: Spring;
  /** Omit to inherit the current signed velocity, in units per second. */
  initialVelocity?: number;
}
export type MotionResult = "finished" | "interrupted" | "disposed";
export interface MotionBinding {
  readonly isAnimating: boolean;
  /** Default curve for subsequent animations. Running effects keep their curve. */
  spring: Spring;
  /** Read analytical state without layout. After disposal, report the last position at rest. */
  sample(): SpringSample;
  /** Set the state directly, e.g. from DragGesture. */
  set(value: number, velocity?: number): void;
  animate(to: number, options?: MotionTarget): Promise<MotionResult>;
  /** Freeze at the current position and clear any momentum. */
  stop(): void;
  /** Cancel and restore the inline property that preceded the binding. */
  dispose(): void;
}

const channels = {
  translateX: ["translate", (x: number) => x + "px 0px", 0.05],
  translateXPercent: ["translate", (x: number) => x + "% 0px", 0.01],
  translateY: ["translate", (y: number) => "0px " + y + "px", 0.05],
  rotate: ["rotate", (a: number) => a + "deg", 0.01],
  scale: ["scale", String, 0.0005],
  opacity: ["opacity", String, 0.001],
  height: ["height", (h: number) => h + "px", 0.05],
} as const;
const owners = new WeakMap<HTMLElement, Set<string>>();

function verify(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("Motion values must be finite");
  return value;
}

interface FrameTrack {
  css: string;
  key: string;
  format: (value: number) => string;
}

interface Playback {
  animation: Animation;
  spring: Spring;
  from: number;
  to: number;
  initialVelocity: number;
  duration: number;
  resolve: (end: MotionResult) => void;
}

/**
 * Keep a single Web Animation running during settling. On retarget, sample its
 * actual timeline (which can be pending, paused or throttled) instead of wall
 * time. We own the inline property until disposal. Leave CSS transitions and
 * competing animations off this property.
 */
export function attachMotion(element: HTMLElement, options: MotionOptions): MotionBinding {
  const { property } = options;
  if (!Object.hasOwn(channels, property)) throw new TypeError("Unsupported motion property");
  const [css, format, tolerance] = channels[property];
  return bind(element, options, tolerance, [{ css, key: css, format }]);
}

function sameRadii(a: number | RectangleCornerRadii, b: number | RectangleCornerRadii) {
  return a === b || (typeof a !== "number" && typeof b !== "number" &&
    a.topLeading === b.topLeading && a.topTrailing === b.topTrailing &&
    a.bottomLeading === b.bottomLeading && a.bottomTrailing === b.bottomTrailing);
}

/** @internal Animate the entire destination page from a top-aligned source image. */
export function attachZoomMotion(
  page: HTMLElement, source: HTMLElement, radius: number | undefined, initialValue: number, spring: Spring,
): MotionBinding | undefined {
  const card = source.getBoundingClientRect(), bounds = page.getBoundingClientRect();
  if (!card.width || !card.height || !bounds.width || !bounds.height ||
      card.right <= bounds.left || card.left >= bounds.right ||
      card.bottom <= bounds.top || card.top >= bounds.bottom) return;

  // Scale uniformly around the page center, then translate to compensate for
  // that origin. Clip rather than vertically stretching the destination image.
  function geometry(rect: DOMRect, box: DOMRect) {
    const scale = rect.width / box.width;
    const radii = radius === undefined ? cornerRadiiOf(source, rect.width, rect.height)
      : Math.min(radius, rect.width / 2, rect.height / 2);
    return {
      scale, width: box.width, height: box.height,
      x: (rect.left - box.left) / box.width + (scale - 1) / 2,
      y: (rect.top - box.top) / box.height + (scale - 1) / 2,
      crop: Math.max(0, box.height - rect.height / scale),
      radii,
    };
  }
  let shape = geometry(card, bounds);
  return bind(page, { initialValue, spring }, 0.01, [
    {
      css: "transform", key: "transform",
      format: p => `translate(${p * shape.x}%, ${p * shape.y}%) scale(${1 + (shape.scale - 1) * p / 100})`,
    },
    {
      css: "clip-path", key: "clipPath",
      format(p) {
        const t = Math.max(0, Math.min(1, p / 100));
        // Interpolate in visible pixels. Scaling the source's local radius
        // would make a small card's corners grow as the page opens.
        const scale = 1 + (shape.scale - 1) * t;
        const r = shape.radii;
        return transitionClip(shape.width, shape.height - t * shape.crop, typeof r === "number" ? t * r : {
          topLeading: t * r.topLeading, topTrailing: t * r.topTrailing,
          bottomLeading: t * r.bottomLeading, bottomTrailing: t * r.bottomTrailing,
        }, scale, scale);
      },
    },
    // At the card endpoint the source still carries its own title and
    // controls. Blend the two sets of content over the first 12% of travel.
    {
      css: "opacity", key: "opacity",
      format: p => String(Math.max(0, Math.min(1, (100 - p) / 12))),
    },
  ], refresh => {
    const view = page.ownerDocument.defaultView;
    const host = page.parentElement;
    if (!view?.ResizeObserver || !host) return;
    // The moving page is transformed, but its clipping host stays in layout.
    // Preserve insets relative to that host across mid-gesture resizes.
    const base = host.getBoundingClientRect();
    const observer = new view.ResizeObserver(() => {
      const box = host.getBoundingClientRect(), next = source.getBoundingClientRect();
      const width = bounds.width + box.width - base.width;
      const height = bounds.height + box.height - base.height;
      if (!next.width || !next.height || width <= 0 || height <= 0) return;
      const updated = geometry(next, new view.DOMRect(bounds.left + box.left - base.left,
        bounds.top + box.top - base.top, width, height));
      if (updated.width === shape.width && updated.height === shape.height &&
          updated.x === shape.x && updated.y === shape.y && updated.scale === shape.scale &&
          updated.crop === shape.crop && sameRadii(updated.radii, shape.radii)) return;
      shape = updated;
      refresh();
    });
    observer.observe(host, { box:"border-box" });
    observer.observe(source, { box:"border-box" });
    return () => observer.disconnect();
  });
}

// A matched transition has several CSS tracks but only one spring timeline.
function bind(
  element: HTMLElement, options: Omit<MotionOptions, "property">,
  tolerance: number, tracks: readonly FrameTrack[],
  observeLayout?: (refresh: () => void) => (() => void) | undefined,
): MotionBinding {
  const { initialValue, accessibilityReduceMotion, epsilon = tolerance } = options;
  let spring = options.spring ?? Spring.smooth();
  if (verify(epsilon) <= 0) throw new RangeError("epsilon must be positive");
  let value = verify(initialValue), velocity = 0;
  const owned = owners.get(element) ?? new Set<string>();
  const style = element.style;
  const previous = tracks.map(({ css }) => {
    if (owned.has(css)) throw new Error("Already animating CSS " + css + " on this element");
    return { css, value: style.getPropertyValue(css), priority: style.getPropertyPriority(css) };
  });
  const media = accessibilityReduceMotion === undefined
    ? element.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")
    : undefined;
  let run: Playback | undefined;
  let disposed = false;

  function sample(): SpringSample {
    if (!run) return { value, velocity, acceleration: 0 };
    const { animation, from, to, initialVelocity, duration, spring } = run;
    const ms = Number(animation.currentTime ?? 0);
    if (ms >= duration * 1000 || animation.playState === "finished" || animation.playState === "idle") {
      return { value: to, velocity: 0, acceleration: 0 };
    }
    const time = Math.max(0, ms / 1000);
    return spring.sample({ from, to, initialVelocity, time });
  }

  function write(next: number, speed: number) {
    value = next;
    velocity = speed;
    for (const track of tracks) style.setProperty(track.css, track.format(value));
  }

  function clear(reason: MotionResult) {
    if (!run) return;
    const old = run;
    run = undefined;
    old.animation.onfinish = old.animation.oncancel = null;
    old.animation.cancel();
    old.resolve(reason);
  }

  function finish(current: Playback) {
    if (run !== current) return;
    write(current.to, 0);
    clear("finished");
  }

  function onPreferenceChange() {
    if (media?.matches && run) finish(run);
  }

  function set(next: number, speed = 0) {
    if (disposed) return;
    verify(next);
    verify(speed);
    clear("interrupted");
    write(next, speed);
  }

  function keyframes(frames: readonly SpringKeyframe[]) {
    return frames.map(({ offset, value }) => {
      const frame: Keyframe = { offset };
      for (const track of tracks) frame[track.key] = track.format(value);
      return frame;
    });
  }

  function animate(to: number, target: MotionTarget = {}): Promise<MotionResult> {
    if (disposed) return Promise.resolve("disposed");
    verify(to);
    const start = sample();
    const from = start.value;
    const initialVelocity = verify(target.initialVelocity ?? start.velocity);
    const curve = target.spring ?? spring;
    if ((accessibilityReduceMotion ?? media?.matches) || !element.animate) {
      set(to);
      return Promise.resolve("finished");
    }
    const { frames, duration } = springKeyframes(curve, { from, to, initialVelocity, epsilon });
    if (duration === 0) {
      set(to);
      return Promise.resolve("finished");
    }
    // Start the replacement before tearing down the old effect so invalid
    // requests cannot strand the UI mid-transition.
    const animation = element.animate(keyframes(frames), {
      duration: duration * 1000, easing: "linear", fill: "both",
    });
    clear("interrupted");
    // Keep the destination underneath the animation. External cancellation
    // clears its timeline before the cancel event, exposing this base style.
    write(to, 0);
    return new Promise(resolve => {
      const current = { animation, spring: curve, from, to, initialVelocity, duration, resolve };
      run = current;
      animation.onfinish = () => finish(current);
      animation.oncancel = () => {
        if (run !== current) return;
        animation.onfinish = animation.oncancel = null;
        run = undefined;
        resolve("interrupted");
      };
    });
  }

  for (const { css } of tracks) owned.add(css);
  owners.set(element, owned);
  write(value, 0);
  const stopLayout = observeLayout?.(() => {
    if (disposed) return;
    write(value, velocity);
    // Replace only the geometric tracks. The active clock, velocity and
    // promise survive, including a paused or interrupted Web Animation.
    if (run) {
      const effect = run.animation.effect as KeyframeEffect | null;
      const { spring, from, to, initialVelocity } = run;
      effect?.setKeyframes(keyframes(springKeyframes(spring, {from,to,initialVelocity,epsilon}).frames));
    }
  });
  media?.addEventListener("change", onPreferenceChange);
  return {
    get isAnimating() { return !!run; },
    get spring() { return spring; },
    set spring(next) { spring = next; },
    sample, set, animate,
    stop() { set(sample().value); },
    dispose() {
      if (disposed) return;
      value = sample().value;
      velocity = 0;
      disposed = true;
      clear("disposed");
      stopLayout?.();
      media?.removeEventListener("change", onPreferenceChange);
      for (const { css, value, priority } of previous) {
        style.setProperty(css, value, priority);
        owned.delete(css);
      }
      if (!owned.size) owners.delete(element);
    },
  };
}
