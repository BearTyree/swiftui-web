import { DragGesture, type DragGestureOptions, type DragGestureValue, type Point } from "./gesture.js";

export type RecognizedGesture = "pan" | "pinch" | "longPress";

export interface CoordinatedPan extends DragGestureValue {
  /** Dominant direction at recognition, retained through reversals. */
  readonly axis: "horizontal" | "vertical";
}

export interface PinchValue {
  /** Relative to the span when the second finger arrived. */
  readonly scale: number;
  /** Midpoint in viewport CSS pixels. */
  readonly center: Point;
}

export interface GestureCoordinatorOptions extends DragGestureOptions {
  readonly shouldBegin?: (event: PointerEvent) => boolean;
  readonly onPan?: (value: CoordinatedPan, event: PointerEvent) => void;
  readonly onPanEnd?: (value: CoordinatedPan, event: PointerEvent) => void;
  /** Seconds, default 0.5. Receives the original pointerdown event once. */
  readonly longPressDuration?: number;
  readonly onLongPress?: (event: PointerEvent) => void;
  readonly onPinch?: (value: PinchValue, event: PointerEvent) => void;
  readonly onPinchEnd?: (value: PinchValue, event: PointerEvent) => void;
  /** Called only for a recognized gesture, including a pan superseded by pinch. */
  readonly onCancel?: (kind: RecognizedGesture) => void;
}

const controls = [
  "a[href]", "button", "input", "textarea", "select", "label", "summary",
  "audio[controls]", "video[controls]", "[contenteditable]:not([contenteditable=false])",
  "[role=button]", "[role=slider]", "[role=link]", "[role=tab]", "[role=textbox]",
  "[role=switch]", "[role=checkbox]", "[role=radio]", "[inert]", "[data-gesture-ignore]",
].join(",");

function sample(e: PointerEvent) {
  return { x: e.clientX, y: e.clientY, time: e.timeStamp / 1000 };
}

// Pointerdown bubbles from the nearest eligible surface. Other listeners
// (including native activation) should still receive the original event.
const claimed = new WeakSet<PointerEvent>();

function contact(event: PointerEvent, host: HTMLElement) {
  const path = event.composedPath();
  const end = path.indexOf(host);
  if (end < 0) return;
  let scroll: Element | undefined;
  for (const node of path.slice(0, end)) {
    if (!("matches" in node)) continue;
    const el = node as Element;
    if (el.matches(controls)) return;
    if (el.hasAttribute("data-gesture-scroll")) scroll ??= el;
  }
  const target = path[0];
  const owner = target && "setPointerCapture" in target ? target as Element : host;
  try {
    owner.setPointerCapture(event.pointerId);
  } catch {
    return; // Detached node or expired pointer.
  }
  return { owner, scroll, point: sample(event), id: event.pointerId };
}

/**
 * Recognize one gesture on a surface. An optional two-touch pinch supersedes
 * a pan or hold. Native controls and [data-gesture-ignore] descendants keep
 * their own input. The innermost eligible coordinator wins. Use ordinary
 * clicks for taps and keyboard equivalents.
 *
 * Set touch-action on the intended surface, for example pan-x pinch-zoom
 * for vertical dragging, or none for custom pinch on a dedicated image.
 * Mark a nested native scroller data-gesture-scroll to yield when it has
 * room. Browsers can cancel pointers once native scrolling starts. For a
 * continuous drag across the boundary, reserve that axis in CSS and use
 * data-gesture-scroll="manual" on the scroller. This mode applies the scroll
 * directly without native momentum. Wheel and keyboard scrolling stay native.
 */
export function attachGestureCoordinator(element: HTMLElement, options: GestureCoordinatorOptions) {
  const drag = new DragGesture(options);
  const duration = options.longPressDuration ?? 0.5;
  if (!Number.isFinite(duration) || duration < 0) {
    throw new RangeError("longPressDuration must be finite and nonnegative");
  }
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  const Abort = view?.AbortController ?? AbortController;
  const lifetime = new Abort();
  let active: (() => void) | undefined;
  let suppressClick = false;

  function begin(start: PointerEvent) {
    if (!start.isPrimary) return;
    suppressClick = false;
    if (claimed.has(start) || start.button !== 0 || start.defaultPrevented || start.ctrlKey || start.metaKey) return;
    if (active || options.shouldBegin?.(start) === false || lifetime.signal.aborted) return;
    const captured = contact(start, element);
    if (!captured) return;
    claimed.add(start);
    const first = captured;
    const { scroll } = first;
    const session = new Abort();
    const { signal } = session;
    let second: typeof first | undefined;
    let kind: RecognizedGesture | undefined;
    let axis: CoordinatedPan["axis"] | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let span = 0;
    let scrollStart = 0, scrollEnd = 0, offset = 0;

    function clear() {
      active = undefined;
      session.abort();
      clearTimeout(timer);
      drag.cancel();
      for (const finger of [first, second]) {
        if (finger?.owner.hasPointerCapture(finger.id)) finger.owner.releasePointerCapture(finger.id);
      }
    }
    const cancel = () => {
      if (signal.aborted) return;
      clear();
      if (kind) options.onCancel?.(kind);
    };
    active = cancel;

    function pinch() {
      const a = first.point, b = second!.point;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      span ||= distance;
      return { scale: span ? distance / span : 1, center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }

    function nextContact(e: PointerEvent) {
      if (e.pointerType !== start.pointerType || e === start) return;
      // A browser can drop both pointerup and lostpointercapture on removal.
      // A new primary of this type means the last session is already over.
      if (e.isPrimary) return cancel();
      if (e.pointerId === first.id || e.pointerType !== "touch") return;
      clearTimeout(timer);
      if (second || e.defaultPrevented || (!options.onPinch && !options.onPinchEnd) ||
          options.shouldBegin?.(e) === false || signal.aborted) return cancel();
      second = contact(e, element);
      if (!second) return cancel();
      const previous = kind;
      kind = undefined;
      if (previous) options.onCancel?.(previous);
      if (signal.aborted) return;
      kind = "pinch";
      suppressClick = true;
      const value = pinch();
      options.onPinch?.(value, e);
    }

    function clampScroll(value: number) {
      return Math.max(Math.min(0, scrollEnd), Math.min(Math.max(0, scrollEnd), value));
    }

    function pan(value: DragGestureValue): CoordinatedPan | undefined {
      const dx = value.translation.x, dy = value.translation.y;
      // Even at zero threshold a stationary tap has no axis and stays a click.
      if (!axis && dx === 0 && dy === 0) return;
      clearTimeout(timer);
      if (!options.onPan && !options.onPanEnd) return;
      if (!axis) {
        const dominant = Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
        axis = drag.axis === "both" ? dominant : drag.axis;
        if (scroll) {
          const vertical = axis === "vertical";
          scrollEnd = vertical ? scroll.scrollHeight - scroll.clientHeight : scroll.scrollWidth - scroll.clientWidth;
          if (!vertical && view?.getComputedStyle(scroll).direction === "rtl") scrollEnd *= -1;
          scrollStart = clampScroll(vertical ? scroll.scrollTop : scroll.scrollLeft);
        }
      }
      const key = axis === "vertical" ? "y" : "x";
      if (!kind && scroll && scrollEnd) {
        const requested = scrollStart - value.translation[key];
        const next = clampScroll(requested);
        if (scroll.getAttribute("data-gesture-scroll") === "manual") {
          scroll.scrollTo({ [key === "y" ? "top" : "left"]: next, behavior: "instant" });
          offset = scrollStart - next;
          suppressClick = true;
          if (next === requested) return;
        } else if (next !== scrollStart) {
          cancel();
          return;
        }
      }
      kind = "pan";
      suppressClick = true;
      if (!offset) return { ...value, axis };
      // Remove just the distance used by the child while retaining the
      // pointer's original velocity and projected end location.
      return {
        ...value, axis,
        startLocation: { ...value.startLocation, [key]: value.startLocation[key] + offset },
        translation: { ...value.translation, [key]: value.translation[key] - offset },
        predictedEndTranslation: { ...value.predictedEndTranslation, [key]: value.predictedEndTranslation[key] - offset },
      };
    }

    function pointer(e: PointerEvent) {
      const finger = first.id === e.pointerId ? first : second?.id === e.pointerId ? second : undefined;
      if (!finger) return;
      if (e.type === "pointercancel" || e.type === "lostpointercapture" || first.owner.isConnected === false ||
          second?.owner.isConnected === false) return cancel();
      const ending = e.type === "pointerup";
      finger.point = sample(e);
      if (second) {
        const value = pinch();
        if (ending) {
          clear();
          options.onPinchEnd?.(value, e);
        } else options.onPinch?.(value, e);
        return;
      }
      if (kind === "longPress") {
        if (ending) clear();
        return;
      }
      if (ending) {
        const result = drag.end(finger.point);
        const value = result.kind === "ended" ? pan(result.value) : undefined;
        if (signal.aborted) return;
        clear();
        if (value) options.onPanEnd?.(value, e);
        return;
      }
      let latest: CoordinatedPan | undefined;
      const batch = e.getCoalescedEvents?.();
      for (const point of batch?.length ? batch : [e]) {
        const value = drag.move(sample(point));
        if (drag.phase === "cancelled") return cancel();
        if (value) latest = pan(value);
        if (signal.aborted) return;
      }
      if (latest) options.onPan?.(latest, e);
    }

    const capture = { capture: true, passive: true, signal };
    for (const type of ["pointermove", "pointerup", "pointercancel", "lostpointercapture"] as const) {
      doc.addEventListener(type, pointer, capture);
    }
    doc.addEventListener("pointerdown", nextContact, capture);
    view?.addEventListener("blur", cancel, { signal });
    doc.addEventListener("visibilitychange", cancel, { signal });
    drag.begin(first.point);
    if (options.onLongPress) {
      doc.addEventListener("scroll", () => clearTimeout(timer), capture);
      timer = setTimeout(() => {
        if (!first.owner.isConnected || !first.owner.hasPointerCapture(first.id)) return cancel();
        kind = "longPress";
        suppressClick = true;
        options.onLongPress?.(start);
      }, duration * 1000);
    }
  }

  const { signal } = lifetime;
  element.addEventListener("pointerdown", begin, { signal, passive: true });
  element.addEventListener("dragstart", e => { if (active) e.preventDefault(); }, { signal });
  element.addEventListener("click", e => {
    // Assistive activation and keyboard clicks have detail zero.
    if (!suppressClick || !e.detail) return;
    suppressClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, { signal, capture: true });

  return {
    cancel() { active?.(); },
    dispose() { lifetime.abort(); active?.(); },
  };
}
