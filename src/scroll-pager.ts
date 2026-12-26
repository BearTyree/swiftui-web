import { interactiveTransition } from "./interactive.js";
import { Spring } from "./spring.js";

export interface ScrollPagerOptions {
  /** Ascending, reachable vertical scroll offsets in CSS pixels, starting at zero. */
  readonly offsets: readonly number[];
  /** Common ancestor when floating controls share the scroll gesture. */
  readonly wheelArea?: HTMLElement;
  readonly initialPage?: number;
  /** Nearest page while scrolling, or the requested destination for goTo. */
  readonly onChange?: (page: number) => void;
  /** Fractional page and scroll position, including direct touch scrolling. */
  readonly onUpdate?: (position: number, y: number) => void;
  readonly spring?: Spring;
}

export interface ScrollPager {
  readonly page: number;
  /** Includes active scrolling, the brief pause before snapping and the spring. */
  readonly isAnimating: boolean;
  goTo(page: number, animated?: boolean): void;
  dispose(): void;
}

/**
 * Settle a native vertical ScrollView at measured stops. The scroll offset
 * stays real for focus, accessibility and nested horizontal scroll views.
 * Rebind with new offsets after layout changes. Do not add CSS snap points.
 */
export function attachScrollPager(
  element: HTMLElement,
  {
    offsets,
    wheelArea = element,
    initialPage = 0,
    onChange,
    onUpdate,
    spring = Spring.smooth({ duration: 0.32 }),
  }: ScrollPagerOptions,
): ScrollPager {
  const stops = [...offsets];
  if (stops[0] !== 0 || stops.some((v, i) => !Number.isFinite(v) || (i && v <= stops[i - 1]!))) {
    throw new RangeError("Scroll offsets must start at zero and increase");
  }
  const view = element.ownerDocument.defaultView!;
  const events = new view.AbortController();
  const { signal } = events;
  const last = stops.length - 1;
  const clamp = (n: number) => Math.max(0, Math.min(last, n));
  const pageIndex = (n: number) => {
    if (!Number.isInteger(n)) throw new RangeError("Expected an integer page");
    return clamp(n);
  };
  let page = pageIndex(initialPage);
  let scrollY = stops[page]!;
  let touch = false,
    native = false;
  let settling: number | undefined;

  function positionAt(y: number) {
    const upper = stops.findIndex((stop) => stop > y);
    if (upper < 0) return last;
    if (!upper) return 0;
    const start = stops[upper - 1]!;
    return upper - 1 + (y - start) / (stops[upper]! - start);
  }
  const motion = interactiveTransition(
    (value) => {
      if (native) return;
      const position = clamp(value);
      const lower = Math.floor(position);
      const start = stops[lower]!;
      const y = start + (position - lower) * ((stops[lower + 1] ?? start) - start);
      element.scrollTo({ top: y, behavior: "instant" });
      // Browsers quantize offsets differently. Ignore only our actual write.
      scrollY = element.scrollTop;
      onUpdate?.(position, y);
    },
    { initialValue: page, spring },
  );

  function select(next: number) {
    if (page === next) return;
    page = next;
    onChange?.(page);
  }
  function goTo(index: number, animated = true) {
    if (signal.aborted) return;
    view.clearTimeout(settling);
    settling = undefined;
    const target = pageIndex(index);
    select(target);
    if (animated && Math.abs(motion.value - target) > 0.0001) void motion.animate(target);
    else motion.set(target);
  }

  // Let the browser handle direct travel and momentum. A wheel event may
  // interrupt a spring before its corresponding scroll event arrives. Wait
  // for both event streams to go quiet, including the tail of a flick.
  function settle() {
    view.clearTimeout(settling);
    if (!touch) settling = view.setTimeout(() => goTo(Math.round(motion.value)), 130);
  }
  function trackScroll() {
    const y = element.scrollTop;
    if (y === scrollY) return;
    scrollY = y;
    const position = positionAt(y);
    native = true;
    motion.set(position);
    native = false;
    settle();
    select(Math.round(position));
    onUpdate?.(position, y);
  }
  element.addEventListener("scroll", trackScroll, { signal, passive: true });
  wheelArea.addEventListener(
    "wheel",
    (event) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        touch ||
        !last ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      )
        return;
      const path = event.composedPath();
      if (path.some((node) => node instanceof view.Element && node.hasAttribute("data-paging-ignore")))
        return;
      // Some browsers latch a scroll gesture to the end it just hit.
      // Preserve an immediate reversal into the content during that gesture.
      const reversingAtEdge = settling !== undefined && (event.deltaY > 0
        ? element.scrollTop <= 0
        : element.scrollTop + element.clientHeight >= element.scrollHeight - 1);
      const interrupted = (motion.isAnimating || reversingAtEdge) && event.cancelable;
      motion.stop();
      settle();
      if (path.includes(element) && !interrupted) return;

      // WebKit can drop the first wheel delta during a programmatic scroll.
      // Apply just that interruption from the displayed offset, then hand the
      // rest back to the browser. Floating controls always need forwarding.
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? element.clientHeight : 1;
      element.scrollBy({ top: event.deltaY * unit, behavior: "instant" });
      trackScroll();
    },
    { passive: false, signal },
  );
  element.addEventListener(
    "touchstart",
    () => {
      touch = true;
      view.clearTimeout(settling);
      motion.stop();
    },
    { signal, passive: true },
  );
  function release(event: TouchEvent) {
    touch = event.touches.length > 0;
    settle();
  }
  element.addEventListener("touchend", release, { signal, passive: true });
  element.addEventListener("touchcancel", release, { signal, passive: true });

  return {
    get page() {
      return page;
    },
    get isAnimating() {
      return touch || settling !== undefined || motion.isAnimating;
    },
    goTo,
    dispose() {
      events.abort();
      view.clearTimeout(settling);
      settling = undefined;
      touch = false;
      motion.dispose();
    },
  };
}
