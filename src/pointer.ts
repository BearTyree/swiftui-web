import { DragGesture, type DragGestureOptions, type DragGestureValue, type DragSample } from "./gesture.js";

export interface PointerDragOptions extends DragGestureOptions {
  /** Reject a candidate before taking capture, e.g. a nested interactive control. */
  readonly shouldBegin?: (event: PointerEvent) => boolean;
  /** At most once per dispatched event, including coalesced pointer moves. */
  readonly onChanged?: (value: DragGestureValue, event: PointerEvent) => void;
  readonly onEnded?: (value: DragGestureValue, event: PointerEvent) => void;
  /** A release below the threshold. Use native click for keyboard-accessible actions. */
  readonly onTap?: (value: DragGestureValue, event: PointerEvent) => void;
  /** Null on disposal or recovery when a removed target never delivered an end event. */
  readonly onCancelled?: (event: PointerEvent | null) => void;
}

function sample(event: PointerEvent): DragSample {
  return { x: event.clientX, y: event.clientY, time: event.timeStamp / 1000 };
}

const endEvents = ["pointerup", "pointercancel", "lostpointercapture"] as const;
const documentOptions = { capture: true, passive: true };

/**
 * Track one primary pointer in viewport CSS pixels and seconds. Call the
 * returned function to detach, release capture and cancel any active drag.
 *
 * Listeners are passive and leave the element's styles alone. Set touch-action
 * on the drag surface in CSS, e.g. `pan-y pinch-zoom` for a horizontal drag.
 */
export function attachDragGesture(
  element: Element & GlobalEventHandlers,
  options: PointerDragOptions,
): () => void {
  const gesture = new DragGesture(options);
  let active: number | undefined;
  let capture: Element = element;
  let fallback: Document | undefined;

  // Removing a pressed descendant can redirect capture loss to the document
  // or, before the first move, skip capture loss entirely.
  function lostOwner(): boolean {
    return capture !== element && (capture.isConnected === false || element.contains?.(capture) === false);
  }

  function documentEnd(event: PointerEvent): void {
    if (event.pointerId === active && lostOwner()) cancel(event);
  }

  function takeCapture(owner: Element, id: number): boolean {
    try {
      owner.setPointerCapture(id);
      capture = owner;
      return true;
    } catch {
      // A stale pointer or detached element cannot deliver a reliable end.
      return false;
    }
  }

  function release(): void {
    const id = active;
    const owner = capture;
    active = undefined;
    capture = element;
    if (fallback) {
      for (const type of endEvents) fallback.removeEventListener(type, documentEnd, documentOptions);
      fallback = undefined;
    }
    if (id !== undefined && owner.hasPointerCapture(id)) owner.releasePointerCapture(id);
  }

  function cancel(event: PointerEvent | null): void {
    if (active === undefined || (event && event.pointerId !== active)) return;
    if (event?.type === "lostpointercapture" && event.target !== capture && !lostOwner()) return;
    gesture.cancel();
    release();
    options.onCancelled?.(event);
  }

  function begin(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || event.defaultPrevented) return;
    if (active !== undefined && lostOwner()) cancel(null);
    if (active !== undefined || options.shouldBegin?.(event) === false) return;
    // Capturing directly on a container redirects an ordinary mouse click
    // away from nested buttons. Their events still bubble while captured.
    const hit = event.target;
    const owner = hit && "setPointerCapture" in hit ? hit as Element : element;
    if (!takeCapture(owner, event.pointerId)) return;
    active = event.pointerId;
    if (owner !== element && element.ownerDocument) {
      fallback = element.ownerDocument;
      for (const type of endEvents) fallback.addEventListener(type, documentEnd, documentOptions);
    }
    const value = gesture.begin(sample(event));
    if (value) options.onChanged?.(value, event);
  }

  function move(event: PointerEvent): void {
    if (event.pointerId !== active) return;
    if (lostOwner()) return cancel(event);
    const points = event.getCoalescedEvents?.();
    // Feed every sample to the velocity estimator, then notify once.
    let value: DragGestureValue | null = null;
    for (const point of points?.length ? points : [event]) {
      value = gesture.move(sample(point)) ?? value;
      if (gesture.phase === "cancelled") {
        cancel(event);
        return;
      }
    }
    if (!value) return;
    // Once dragging, redirect release away from the original control.
    // Its subsequent lostpointercapture event belongs to the previous owner.
    if (capture !== element && !takeCapture(element, event.pointerId)) {
      cancel(event);
      return;
    }
    options.onChanged?.(value, event);
  }

  function end(event: PointerEvent): void {
    if (event.pointerId !== active) return;
    const result = gesture.end(sample(event));
    release();
    if (result.kind === "ended") options.onEnded?.(result.value, event);
    else if (result.kind === "tap") options.onTap?.(result.value, event);
    else options.onCancelled?.(event);
  }

  const listeners = [
    ["pointerdown", begin],
    ["pointermove", move],
    ["pointerup", end],
    ["pointercancel", cancel],
    ["lostpointercapture", cancel],
  ] as const;
  for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: true });

  return () => {
    for (const [type, listener] of listeners) element.removeEventListener(type, listener);
    cancel(null);
  };
}
