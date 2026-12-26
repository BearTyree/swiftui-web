import type { DragGestureValue } from "./gesture.js";
import { attachDragGesture } from "./pointer.js";

export { attachPagerMotion, type PagerMotion, type PagerMotionOptions } from "./pager-motion.js";
export { attachScrollPager, type ScrollPager, type ScrollPagerOptions } from "./scroll-pager.js";

export interface PagingOptions {
  /** Signed progress in viewport widths, clamped to [-1, 1]. Leftward drag means next (+1). */
  readonly onDrag: (fraction: number) => void;
  /** Settle one page, or return to the current page (0). Velocity is in viewport widths/s. */
  readonly onRelease: (direction: -1 | 0 | 1, velocity: number) => void;
  /** Forward horizontal pans from another coordinator instead of taking pointer capture. */
  readonly wheelOnly?: boolean;
}

export interface PagingBinding {
  /** In wheelOnly mode, forward horizontal samples to share the same preview and release policy. */
  onPan(value: DragGestureValue, event: PointerEvent): void;
  onPanEnd(value: DragGestureValue, event: PointerEvent): void;
  /** Cancel the current preview, including a partial wheel stroke. */
  cancel(): void;
  dispose(): void;
}

const controls = [
  "button", "a[href]", "input", "select", "textarea", "label", "summary",
  "video[controls]", "audio[controls]", "[contenteditable]:not([contenteditable=false])",
  "[tabindex]", "[role=button]", "[role=slider]", "[role=link]", "[role=tab]",
  "[role=switch]", "[role=checkbox]", "[role=radio]", "[role=textbox]", "[data-paging-ignore]",
].join(",");

function ignores(event: Event, host: HTMLElement): boolean {
  for (const node of event.composedPath()) {
    if (node === host) break;
    if ("matches" in node && (node as Element).matches(controls)) return true;
  }
  return false;
}

function fraction(distance: number, width: number): number {
  return Math.max(-1, Math.min(1, distance / width)) || 0;
}

/**
 * Page a horizontal viewport by touch, primary mouse/pen drag, trackpad or
 * Shift+wheel. Give the host touch-action: pan-y pinch-zoom and user-select:
 * none. Mark independent nested scrollers with data-paging-ignore. Provide
 * ordinary previous/next buttons for keyboard and single-click access.
 */
export function attachPaging(
  element: HTMLElement, { onDrag, onRelease, wheelOnly }: PagingOptions,
): PagingBinding {
  const view = element.ownerDocument.defaultView;
  const events = new (view?.AbortController ?? AbortController)();
  const { signal } = events;
  const viewportWidth = () => element.getBoundingClientRect?.().width ?? element.clientWidth;
  let width = 0;
  let progress: number | undefined;
  let suppressClick = false;

  // Wheel events expose no portable gesture-end or momentum flag. Treat
  // contiguous deltas as one stroke, including its inertial tail.
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  let committed = false;
  let distance = 0;
  let lastTime = 0;
  let wheelWidth = 0;

  function finishWheel() {
    if (wheelTimer === undefined) return;
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    if (!committed) onRelease(0, 0);
  }

  element.addEventListener("wheel", event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        progress !== undefined || ignores(event, element)) return;
    // Some browsers already translate Shift+wheel onto the horizontal axis.
    const dx = event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)
      ? event.deltaY : event.deltaX;
    if (!dx || (!event.shiftKey && Math.abs(dx) <= Math.abs(event.deltaY))) return;
    if (wheelTimer === undefined) {
      wheelWidth = viewportWidth();
      if (!wheelWidth) return;
      distance = 0;
      lastTime = event.timeStamp;
      committed = false;
    }
    event.preventDefault();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(finishWheel, 160);
    if (committed) return;

    const pixels = dx * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? wheelWidth : 1);
    distance += pixels;
    const elapsed = event.timeStamp - lastTime;
    lastTime = event.timeStamp;
    const threshold = Math.min(event.shiftKey ? 40 : 100, wheelWidth * 0.2);
    onDrag(fraction(distance, wheelWidth));
    if (wheelTimer !== undefined && Math.abs(distance) >= threshold) {
      committed = true;
      // A single discrete wheel tick has no measured release velocity.
      const velocity = elapsed > 0 ? pixels * 1000 / (elapsed * wheelWidth) : 0;
      onRelease(distance > 0 ? 1 : -1, velocity);
    }
  }, { signal, passive: false });

  function cancelDrag() {
    width = 0;
    if (progress === undefined) return;
    progress = undefined;
    onRelease(0, 0);
  }

  function preview(value: DragGestureValue, event: PointerEvent) {
    if (signal.aborted) return;
    if (wheelOnly && !width && event.composedPath().includes(element) && !ignores(event, element)) {
      width = viewportWidth();
    }
    if (!width) return;
    finishWheel();
    if (!width) return; // A wheel release callback can cancel or dispose the binding.
    const next = fraction(-value.translation.x, width);
    if (next === progress) return;
    progress = next;
    onDrag(next);
  }

  function release(value: DragGestureValue, event: PointerEvent) {
    preview(value, event);
    if (progress === undefined) return;
    progress = undefined;
    const travel = -value.translation.x;
    // Use the same projection even when a surrounding gesture coordinator
    // has its own prediction horizon for other axes.
    const projected = travel - 0.16 * value.velocity.x;
    const advance = Math.abs(travel) >= 16 && travel * projected > 0 &&
      Math.abs(projected) >= Math.min(280, width * 0.25);
    const velocity = -value.velocity.x / width || 0;
    width = 0;
    onRelease(advance ? (travel > 0 ? 1 : -1) : 0, velocity);
  }

  let detach: (() => void) | undefined;
  function cancel() {
    if (detach) {
      const releaseCapture = detach;
      detach = undefined;
      releaseCapture();
      if (!signal.aborted) detach = bind();
    }
    cancelDrag();
    finishWheel();
  }
  function dispose() {
    events.abort();
    cancel();
  }
  const binding = { onPan: preview, onPanEnd: release, cancel, dispose };
  if (wheelOnly) return binding;

  element.addEventListener("pointerdown", event => {
    if (event.isPrimary) suppressClick = false;
    else if (event.pointerType === "touch") {
      // Yield to native pinch zoom immediately, including capture on a child.
      cancel();
    }
  }, { signal, passive: true });

  const bind = () => attachDragGesture(element, {
    axis: "horizontal", minimumDistance: 8,
    shouldBegin(event) {
      if (event.ctrlKey || event.metaKey || ignores(event, element)) return false;
      width = viewportWidth();
      return width > 0;
    },
    onChanged: preview,
    onEnded(value, event) {
      suppressClick = true;
      release(value, event);
    },
    onCancelled: cancelDrag,
  });
  detach = bind();

  element.addEventListener("dragstart", event => {
    if (!ignores(event, element)) event.preventDefault();
  }, { signal });
  element.addEventListener("click", event => {
    // Keyboard and assistive-technology activation carry no click count.
    if (!suppressClick || !event.detail || ignores(event, element)) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { signal, capture: true });

  return binding;
}
