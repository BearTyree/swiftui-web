import { nearestSnapPoint } from "./bounds.js";
import type { DragGestureValue } from "./gesture.js";
import { attachMotion, type MotionBinding } from "./motion.js";
import { attachDragGesture } from "./pointer.js";
import { Spring } from "./spring.js";

/** Fractions of the full dialog height or absolute CSS pixels. */
export type PresentationDetent = "medium" | "large" | { readonly fraction: number } | { readonly height: number };

export interface SheetOptions {
  readonly panel: HTMLElement;
  /** A sibling of the panel, painted at its desired maximum dimming strength. */
  readonly backdrop: HTMLElement;
  /** Use a dedicated handle with touch-action: none. Arrow keys resize a focused handle. */
  readonly handle: HTMLElement;
  /** Opt into sizing the panel. Medium is half the dialog, large is the whole dialog. */
  readonly presentationDetents?: readonly PresentationDetent[];
  /** Defaults to the first supplied detent. */
  readonly initialDetent?: PresentationDetent;
  /** Optional nested native scroller. From the top, drag to resize before scrolling. */
  readonly scrollView?: HTMLElement;
  /** Called when a different target is selected, before it settles. */
  readonly onDetentChange?: (detent: PresentationDetent) => void;
  /** Called once after dismissal, including a native dialog close. */
  readonly onDismiss?: () => void;
}

export interface SheetBinding {
  /** The current target. The native dialog stays modal during dismissal. */
  readonly isPresented: boolean;
  /** Undefined if the panel is sized by CSS. */
  readonly selectedDetent: PresentationDetent | undefined;
  /** Set the target even when closed. The last selection persists across presentations. */
  selectDetent(detent: PresentationDetent): Promise<void>;
  present(): Promise<void>;
  dismiss(): Promise<void>;
  dispose(): void;
}

const entering = Spring.smooth({ duration: 0.32 });
const exiting = Spring.smooth({ duration: 0.24 });

function pixels(detent: PresentationDetent, available: number): number {
  if (detent === "medium") return available / 2;
  if (detent === "large") return available;
  if (typeof detent === "object" && detent !== null) {
    if ("fraction" in detent && !("height" in detent) &&
        Number.isFinite(detent.fraction) && detent.fraction > 0 && detent.fraction <= 1) {
      return detent.fraction * available;
    }
    if ("height" in detent && !("fraction" in detent) &&
        Number.isFinite(detent.height) && detent.height > 0) {
      return Math.min(detent.height, available);
    }
  }
  throw new RangeError("Expected medium, large, a fraction in (0, 1], or a positive height");
}

function same(a: PresentationDetent, b: PresentationDetent) {
  return a === b || (typeof a === "object" && typeof b === "object" &&
    ("height" in a ? "height" in b && a.height === b.height : "fraction" in b && a.fraction === b.fraction));
}

/**
 * A bottom-aligned panel in a full-size, transparent <dialog>. Make the native
 * ::backdrop transparent. showModal() owns focus containment, inertness and
 * focus restoration. Provide a labelled close button alongside the gesture.
 *
 * With detents, give the panel box-sizing:border-box and allow its height to
 * change freely. For scrolling use a flex column with a min-height:0,
 * overflow:auto child. Leave touch-action:auto on that child for native pans.
 */
export function attachSheet(
  dialog: HTMLDialogElement,
  { panel, backdrop, handle, onDismiss, presentationDetents, initialDetent, scrollView, onDetentChange }: SheetOptions,
): SheetBinding {
  const detents = presentationDetents ? [...presentationDetents] : [];
  if (!detents.length && (presentationDetents || scrollView || initialDetent !== undefined)) {
    throw new RangeError("Expected at least one presentation detent");
  }
  for (const detent of detents) pixels(detent, 1);
  function choice(detent: PresentationDetent) {
    pixels(detent, 1);
    const found = detents.find(d => same(d, detent));
    if (!found) throw new RangeError("Select a supplied presentation detent");
    return found;
  }
  let selected = initialDetent === undefined ? detents[0] : choice(initialDetent);
  let mounted = dialog.open;
  let presented = mounted;
  let disposed = false;
  let revision = 0;
  let settling = Promise.resolve();
  let origin: number | undefined;
  let height = 1;
  let available = 0;
  let stops: number[] = [];
  let detach: (() => void) | undefined;

  // Animate the real layout height between stops so the last row of a
  // scroller stays reachable. Use translation alone for entry and exit.
  function measure() {
    if (!selected) return Math.max(1, panel.offsetHeight);
    available = Math.max(1, dialog.clientHeight);
    stops = detents.map(d => pixels(d, available));
    return pixels(selected, available);
  }
  const slide = attachMotion(panel, { property: "translateY", initialValue: 0 });
  let dim: MotionBinding | undefined;
  let size: MotionBinding | undefined;
  try {
    dim = attachMotion(backdrop, { property: "opacity", initialValue: mounted ? 1 : 0, epsilon: 0.0002 });
    if (selected) size = attachMotion(panel, { property: "height", initialValue: mounted ? measure() : 0 });
  } catch (error) {
    slide.dispose();
    dim?.dispose();
    throw error;
  }
  const shade = dim;

  function finishClose() {
    if (!mounted) return;
    mounted = presented = false;
    ++revision;
    origin = undefined;
    detach?.();
    detach = undefined;
    slide.set(0);
    shade.set(0);
    size?.stop();
    if (dialog.open) dialog.close();
    onDismiss?.();
  }

  function transition(show: boolean, velocity?: number, resize = false): Promise<void> {
    if (disposed) return Promise.resolve();
    if (!dialog.open && !show) {
      finishClose();
      return Promise.resolve();
    }
    if (dialog.open && presented === show && origin === undefined && !resize) return settling;
    const opening = !dialog.open;
    if (opening) {
      dialog.showModal();
      mounted = true;
    }
    const target = measure();
    if (opening) {
      size?.set(target);
      slide.set(target);
      shade.set(0);
      detach ??= bindGestures();
    }
    const current = size?.sample();
    height = current?.value ?? target;
    const token = ++revision;
    presented = show;
    origin = undefined;
    const spring = show ? entering : exiting;
    const { value, velocity: speed } = slide.sample();
    // Split visible height into panel height minus offset. Only the offset
    // moves below the bottom detent. Pass velocity to the active channel.
    const down = velocity ?? (speed - (current?.velocity ?? 0));
    const resizing = size && show && value === 0;
    // A critically damped trajectory stays within the bounds if its initial
    // velocity is between -ωx and ω(max - x). Keep momentum inside them.
    const omega = 2 * Math.PI / spring.duration;
    const v = resizing ? 0 : Math.max(-omega * value, Math.min(down, omega * (height - value)));
    if (!show) size?.stop();
    // The viewport may have changed, leaving the old size outside new
    // bounds. Include that starting size to avoid injecting velocity.
    const grow = resizing ? Math.max(omega * (Math.min(height, ...stops) - height),
      Math.min(-down, omega * (Math.max(height, ...stops) - height))) : 0;
    settling = Promise.all([
      show && size?.animate(target, { spring, initialVelocity: grow }),
      slide.animate(show ? 0 : height, { spring, initialVelocity: v }),
      shade.animate(show ? 1 : 0, { spring, initialVelocity: -v / height }),
    ]).then(() => {
      if (token === revision && !show) finishClose();
    });
    return settling;
  }

  function selectDetent(detent: PresentationDetent, velocity?: number) {
    if (disposed) return Promise.resolve();
    const next = choice(detent);
    const changed = next !== selected;
    selected = next;
    const result = presented ? transition(true, velocity, changed) : Promise.resolve();
    if (changed) onDetentChange?.(next);
    return result;
  }

  function begin() {
    ++revision;
    const target = measure();
    height = size?.sample().value ?? target;
    origin = height - slide.sample().value;
    presented = true;
  }

  function drag(value: DragGestureValue, scroll?: HTMLElement) {
    if (origin === undefined) return;
    const raw = origin - value.translation.y;
    const max = size ? Math.max(...stops) : height;
    const visible = Math.max(0, Math.min(max, raw));
    const velocity = visible === 0 || visible === max ? 0 : value.velocity.y;
    if (size) {
      height = Math.max(Math.min(...stops), visible);
      size.set(height, visible === height ? -velocity : 0);
    }
    slide.set(height - visible, visible < height ? velocity : 0);
    shade.set(visible / height, visible < height ? -velocity / height : 0);
    // Spend only the motion remaining after expansion on the list.
    if (scroll) scroll.scrollTop = Math.max(0, raw - max);
  }

  function release(value: DragGestureValue, scroll?: HTMLElement) {
    if (origin === undefined) return;
    drag(value, scroll);
    const state = slide.sample();
    const down = state.velocity - (size?.sample().velocity ?? 0);
    const projected = height - state.value - down * 0.18;
    if (value.translation.y >= 3 && projected <= height * 0.55 &&
        (!size || height <= Math.min(...stops))) {
      void transition(false, down);
    } else if (selected && Math.abs(value.translation.y) >= 3) {
      const stop = nearestSnapPoint(projected, stops, -down);
      // Several detents can collapse to the same height after rotation.
      const next = pixels(selected, available) === stop ? selected : detents[stops.indexOf(stop)]!;
      void selectDetent(next, down);
    } else void transition(true);
  }

  function keyboard(event: KeyboardEvent) {
    if (!selected || event.target !== handle || event.defaultPrevented || !presented) return;
    const current = pixels(selected, available);
    let y: number;
    switch (event.key) {
      case "ArrowUp": y = Math.min(...stops.filter(s => s > current)); break;
      case "ArrowDown": y = Math.max(...stops.filter(s => s < current)); break;
      case "Home": y = Math.min(...stops); break;
      case "End": y = Math.max(...stops); break;
      default: return;
    }
    event.preventDefault();
    const next = detents[stops.indexOf(y)];
    if (next && y !== current) void selectDetent(next);
  }

  function bindGestures() {
    const unbind = attachDragGesture(handle, {
      minimumDistance: 0,
      shouldBegin: () => origin === undefined,
      onChanged(value, event) {
        if (event.type === "pointerdown") begin();
        drag(value);
      },
      onEnded: value => release(value),
      onCancelled() {
        if (origin !== undefined) void transition(true, 0);
      },
    });
    if (!size) return unbind;
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      if (presented && available !== dialog.clientHeight) void transition(true, 0, true);
    });
    observer?.observe(dialog);
    handle.addEventListener("keydown", keyboard);
    const unbindScroll = scrollView && bindScroll(scrollView, size);
    return () => {
      observer?.disconnect();
      handle.removeEventListener("keydown", keyboard);
      unbindScroll?.();
      unbind();
    };
  }

  function bindScroll(scroll: HTMLElement, resizeMotion: MotionBinding) {
    // Never take a native pan that starts inside a scrolled list, nor an
    // upward pan on a fully expanded sheet. Once claimed, retain ownership
    // through reversal and cancellation to avoid browser/sheet contention.
    let pending = false;
    let claimed = false;
    const unbind = attachDragGesture(scroll, {
      axis: "vertical", minimumDistance: 5,
      shouldBegin(event) {
        if (origin !== undefined || scroll.scrollTop > 0 || !presented) return false;
        const target = event.target as Element;
        if (handle.contains(target) || target.closest("input,select,textarea,[contenteditable],[data-sheet-ignore]")) return false;
        pending = true;
        return true;
      },
      onChanged(value) {
        if (pending) {
          pending = false;
          if (origin !== undefined || scroll.scrollTop > 0 || !presented) return;
          if (value.translation.y < 0 && resizeMotion.sample().value - slide.sample().value >= Math.max(...stops)) return;
          claimed = true;
          begin();
        }
        if (claimed) drag(value, scroll);
      },
      onEnded(value) {
        if (claimed) release(value, scroll);
        claimed = false;
      },
      onCancelled() {
        if (claimed && origin !== undefined) {
          scroll.scrollTop = 0;
          void transition(true, 0);
        }
        claimed = false;
      },
    });
    function preventScroll(event: TouchEvent) {
      if (claimed && event.cancelable) event.preventDefault();
    }
    scroll.addEventListener("touchmove", preventScroll, { passive: false });
    return () => {
      scroll.removeEventListener("touchmove", preventScroll);
      unbind();
    };
  }

  function dismiss() { return transition(false); }
  function cancel(event: Event) {
    event.preventDefault();
    void dismiss();
  }
  function closed() {
    // A close event can arrive after a subsequent showModal().
    if (!dialog.open) finishClose();
  }
  if (mounted) detach = bindGestures();
  dialog.addEventListener("cancel", cancel);
  dialog.addEventListener("close", closed);
  backdrop.addEventListener("click", dismiss);

  return {
    get isPresented() { return presented; },
    get selectedDetent() { return selected; },
    selectDetent,
    present: () => transition(true),
    dismiss,
    dispose() {
      if (disposed) return;
      disposed = true;
      ++revision;
      origin = undefined;
      detach?.();
      dialog.removeEventListener("cancel", cancel);
      dialog.removeEventListener("close", closed);
      backdrop.removeEventListener("click", dismiss);
      slide.dispose();
      shade.dispose();
      size?.dispose();
      presented = false;
      if (mounted && dialog.open) dialog.close();
      mounted = false;
    },
  };
}
