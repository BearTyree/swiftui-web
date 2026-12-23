import { attachMotion, attachZoomMotion } from "./motion.js";
import { attachDragGesture } from "./pointer.js";
import type { DragGestureValue } from "./gesture.js";
import { Spring } from "./spring.js";

export interface NavigationStackOptions {
  readonly spring?: Spring;
  /** Fraction of the screen traveled by the covered page, from 0 through 1. */
  readonly parallax?: number;
  /** Reserved leading edge in CSS px. Set to zero to disable swipe back. */
  readonly edgeWidth?: number;
  /** Runs when a pop commits, before the outgoing element is removed. */
  readonly onPop?: (page: HTMLElement, reason: "programmatic" | "gesture") => void;
}

export interface NavigationStack {
  readonly depth: number;
  readonly current: HTMLElement;
  push(page: HTMLElement, options?: {
    focus?: HTMLElement;
    /**
     * Zoom a visible card into a page with a matching, top-aligned image.
     * Mark a nested destination scroller with data-navigation-scroll to
     * fall back to a slide when the top image has scrolled away.
     */
    source?: HTMLElement;
    /** Visible radius in CSS pixels. Omit to read the source at each transition. */
    sourceRadius?: number;
  }): Promise<void>;
  pop(): Promise<void>;
  dispose(): void;
}

// Fitted to a SwiftUI NavigationStack on macOS. See tools/NavigationReference.swift.
export const navigationSpring = new Spring({ duration: 0.49, bounce: -0.02 });

/**
 * Mount a stack inside a positioned clipping host. Pages are opaque, equally
 * sized, absolutely positioned siblings with their own scroll containers.
 * Pass detached page elements to push. The binding retains covered pages and
 * removes popped ones. Route and history ownership stay with the caller.
 */
export function attachNavigationStack(
  host: HTMLElement, root: HTMLElement, options: NavigationStackOptions = {},
): NavigationStack {
  const { spring = navigationSpring, parallax = 0.28, edgeWidth = 24, onPop } = options;
  if (root.parentElement !== host) throw new Error("The root page must be a direct child of the host");
  if (!(parallax >= 0 && parallax <= 1) || !Number.isFinite(edgeWidth) || edgeWidth < 0) {
    throw new RangeError("Invalid navigation parallax or edge width");
  }
  if (spring.damping <= 0) throw new RangeError("Navigation requires a damped spring");
  const doc = host.ownerDocument;
  const dir = doc.defaultView?.getComputedStyle(host).direction === "rtl" ? -1 : 1;
  const wasInert = root.inert;
  const pages: {
    page: HTMLElement; returnTo: HTMLElement | null;
    source: HTMLElement | undefined; sourceRadius: number | undefined;
  }[] = [{ page: root, returnTo: null, source: undefined, sourceRadius: 0 }];
  const current = () => pages[pages.length - 1]!.page;
  const edge = doc.createElement("div");
  edge.dataset.navigationEdge = "";
  edge.setAttribute("aria-hidden", "true");
  edge.style.cssText = "position:absolute;top:0;bottom:0;inset-inline-start:0;touch-action:pan-y pinch-zoom;z-index:1";
  edge.style.width = edgeWidth + "px";
  edge.hidden = true;
  host.append(edge);
  let disposed = false;
  let pair: ReturnType<typeof createPair> | undefined;
  let origin: number | undefined;
  let rejected = false;

  function createPair(front: HTMLElement, behind: HTMLElement, initial: number) {
    // Measure once for this interaction, and again for the return trip in
    // case the card moved or the viewport changed while the page was open.
    const { source, sourceRadius } = pages[pages.length - 1]!;
    const zoom = source?.isConnected && behind.contains(source) && !front.scrollTop &&
      !front.querySelector("[data-navigation-scroll]")?.scrollTop
      ? attachZoomMotion(front, source, sourceRadius, initial, spring)
      : undefined;
    const direction = zoom ? 1 : dir;
    const drift = zoom ? 0 : parallax * dir;
    const shade = doc.createElement("div");
    shade.style.cssText = "position:absolute;inset:0;background:black;pointer-events:none";
    shade.style.backgroundColor = zoom ? "rgb(0 0 0 / 36%)" : "rgb(0 0 0 / 12%)";
    shade.setAttribute("aria-hidden", "true");
    front.before(shade);
    // Use the same normalized trajectory on all three layers. Translation
    // percentages adapt to changing widths without restarting an animation.
    const slide = zoom ?? attachMotion(front, { property: "translateXPercent", initialValue: initial * dir, spring });
    const under = attachMotion(behind, {
      property: "translateXPercent", initialValue: (initial - 100) * drift,
      epsilon: 0.01 * (parallax || 1), spring,
    });
    const dim = attachMotion(shade, { property: "opacity", initialValue: 1 - initial / 100, epsilon: 0.0001, spring });
    let revision = 0;
    let removing = false;
    function finish() {
      ++revision;
      slide.dispose();
      under.dispose();
      dim.dispose();
      shade.remove();
      if (removing) front.remove();
      pair = undefined;
    }
    return {
      front, finish,
      get removing() { return removing; },
      get position() { return slide.sample().value * direction; },
      set(position: number, velocity: number) {
        ++revision;
        slide.set(position * direction, velocity * direction);
        under.set((position - 100) * drift, velocity * drift);
        dim.set(1 - position / 100, -velocity / 100);
      },
      async settle(pop: boolean) {
        removing = pop;
        const run = ++revision;
        const to = pop ? 100 : 0;
        const { value, velocity } = slide.sample();
        // Carry the finger's actual velocity up to the speed that would
        // take a critical spring past the edge and uncover the host.
        const k = Math.sqrt(spring.stiffness / spring.mass);
        const v = Math.max(-value * direction * k, Math.min((100 - value * direction) * k, velocity * direction));
        await Promise.all([
          slide.animate(to * direction, { initialVelocity: v * direction }),
          under.animate((to - 100) * drift, { initialVelocity: v * drift }),
          dim.animate(1 - to / 100, { initialVelocity: -v / 100 }),
        ]);
        if (revision === run) finish();
      },
    };
  }

  function ensurePair() {
    const front = current();
    if (pair?.front !== front) pair?.finish();
    return pair ??= createPair(front, pages[pages.length - 2]!.page, 0);
  }

  function pop(reason: "programmatic" | "gesture" = "programmatic") {
    if (disposed || pages.length < 2) return Promise.resolve();
    origin = undefined;
    const transition = ensurePair();
    const { page, returnTo } = pages.pop()!;
    page.inert = true;
    current().inert = false;
    edge.hidden = pages.length === 1;
    const done = transition.settle(true);
    if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    onPop?.(page, reason);
    return done;
  }

  function track(drag: DragGestureValue) {
    if (disposed || rejected || pages.length < 2 || pair?.removing) return;
    const dx = drag.translation.x * dir;
    if (origin === undefined && dx <= Math.abs(drag.translation.y)) {
      rejected = true;
      return;
    }
    const transition = ensurePair();
    origin ??= transition.position;
    const scale = 100 / Math.max(1, host.clientWidth);
    const position = Math.max(0, Math.min(100, origin + dx * scale));
    const velocity = drag.velocity.x * dir * scale;
    transition.set(position, velocity);
    return position + velocity * 0.18;
  }
  function cancel() {
    rejected = false;
    if (origin === undefined) return;
    origin = undefined;
    if (pair && !pair.removing && !disposed) void pair.settle(false);
  }
  const detach = attachDragGesture(edge, {
    axis: "horizontal", minimumDistance: 4,
    onChanged: track,
    onEnded(drag) {
      const projected = track(drag);
      if (projected !== undefined && projected >= 50) void pop("gesture");
      else cancel();
    },
    onCancelled: cancel,
  });

  return {
    get depth() { return pages.length; },
    get current() { return current(); },
    push(page, { focus, source, sourceRadius } = {}) {
      if (disposed) return Promise.resolve();
      if (page.parentNode || page === host || page.ownerDocument !== doc) {
        throw new Error("Push a detached page from the same document");
      }
      if (sourceRadius !== undefined && (!Number.isFinite(sourceRadius) || sourceRadius < 0)) {
        throw new RangeError("sourceRadius must be finite and nonnegative");
      }
      origin = undefined;
      pair?.finish();
      const previous = current();
      const active = doc.activeElement;
      const returnTo = previous.contains(active) && active && "focus" in active ? active as HTMLElement : null;
      previous.inert = true;
      page.inert = false;
      edge.before(page);
      pages.push({ page, returnTo, source, sourceRadius });
      edge.hidden = !edgeWidth;
      pair = createPair(page, previous, 100);
      const done = pair.settle(false);
      focus?.focus({ preventScroll: true });
      return done;
    },
    pop: () => pop(),
    dispose() {
      if (disposed) return;
      disposed = true;
      detach();
      edge.remove();
      pair?.finish();
      for (const item of pages.splice(1)) item.page.remove();
      root.inert = wasInert;
    },
  };
}
