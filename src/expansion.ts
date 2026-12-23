import { attachGestureCoordinator, type CoordinatedPan } from "./coordination.js";
import { interactiveTransition } from "./interactive.js";
import { matchedGeometryEffect } from "./matched.js";
import { attachPaging, type PagingOptions } from "./paging.js";
import { Spring } from "./spring.js";
import { updateCoverProgress } from "./presentation-progress.js";
import { bindPresentationLayers, type MatchedPresentationLayers } from "./presentation-effects.js";

export { appear, type AppearOptions, type MatchedPresentationLayers } from "./presentation-effects.js";

export interface MatchedPresentationOptions {
  readonly source: HTMLElement;
  readonly destination: HTMLElement;
  /** Native button. Activation and an upward drag both present the dialog. */
  readonly trigger: HTMLElement;
  readonly sourceRadius?: number;
  readonly radius?: number;
  /** Horizontal paging inside the matched view, including wheel and trackpad. */
  readonly paging?: Omit<PagingOptions, "wheelOnly">;
  /** Coordinate the background, content and overlay with the matched view. */
  readonly layers?: MatchedPresentationLayers;
  /** Observe progress after updating the layers. Range 0 (closed) to 1 (open). */
  readonly onProgress?: (progress: number) => void;
}

export interface MatchedPresentation {
  /** Current target. The dialog remains modal through the return animation. */
  readonly isPresented: boolean;
  present(): Promise<void>;
  dismiss(): Promise<void>;
  dispose(): void;
}

const settle = Spring.smooth({ duration: 0.4 });
const clamp = (p: number) => Math.max(0, Math.min(1, p));

/**
 * Expand a thumbnail into a modal, with interactive downward dismissal.
 * Keep both endpoints in their final layouts, with no transformed ancestors.
 * Corners follow the two views automatically. The destination owns the
 * transform during presentation. The source stays mounted.
 * Set touch-action:none on trigger and destination, pan-x pinch-zoom on other
 * drag surfaces, and data-gesture-ignore on any nested native scrollers.
 * Leave the dialog and ::backdrop transparent. Supply a visible close button.
 */
export function attachMatchedPresentation(
  dialog: HTMLDialogElement,
  options: MatchedPresentationOptions,
): MatchedPresentation {
  const { source, destination, trigger, paging, onProgress } = options;
  const doc = dialog.ownerDocument;
  const view = doc.defaultView;
  if (!dialog.contains(destination) || dialog.contains(source) || dialog.contains(trigger) ||
      trigger.ownerDocument !== doc || source.ownerDocument !== doc || dialog.open) {
    throw new TypeError("Use a closed dialog containing only the destination, with an external trigger and source");
  }
  const geometry = matchedGeometryEffect(destination, source, options);
  let layers: ReturnType<typeof bindPresentationLayers> | undefined;
  let motion: ReturnType<typeof interactiveTransition>;
  try {
    if (options.layers) layers = bindPresentationLayers(dialog, destination, options.layers);
    motion = interactiveTransition(value => {
      const p = clamp(value);
      geometry.set(p);
      layers?.set(p);
      updateCoverProgress(dialog,p);
      onProgress?.(p);
    }, { spring: settle });
  } catch (error) {
    layers?.dispose();
    updateCoverProgress(dialog,undefined);
    geometry.dispose();
    throw error;
  }

  let disposed = false;
  let mounted = false;
  let presented = false;
  let revision = 0;
  let settling = Promise.resolve();
  let returnTo: Element | null = null;
  let opacity = "", priority = "";
  let drag: { origin: number; distance: number } | undefined;

  const refresh = () => { if (mounted) geometry.refresh(); };
  const observer = view?.ResizeObserver && new view.ResizeObserver(refresh);
  function mount() {
    if (mounted) return;
    returnTo = doc.activeElement;
    dialog.showModal();
    mounted = true;
    opacity = source.style.getPropertyValue("opacity");
    priority = source.style.getPropertyPriority("opacity");
    source.style.setProperty("opacity", "0");
    refresh();
    for (const node of [source, destination, dialog]) observer?.observe(node);
    view?.addEventListener("resize", refresh);
    view?.visualViewport?.addEventListener("resize", refresh);
  }

  function unmount() {
    if (!mounted) return;
    ++revision;
    mounted = presented = false;
    drag = undefined;
    collapse.cancel();
    expand.cancel();
    pages?.cancel();
    observer?.disconnect();
    view?.removeEventListener("resize", refresh);
    view?.visualViewport?.removeEventListener("resize", refresh);
    source.style.setProperty("opacity", opacity, priority);
    if (motion.value || motion.isAnimating) motion.set(0);
    if (dialog.open) dialog.close();
    // WebKit does not necessarily focus a clicked button before showModal.
    if (!doc.activeElement || doc.activeElement === doc.body || dialog.contains(doc.activeElement)) {
      const target = returnTo?.isConnected && returnTo !== doc.body && "focus" in returnTo
        ? returnTo as HTMLElement : trigger;
      target.focus({ preventScroll: true });
    }
    returnTo = null;
  }

  function transition(show: boolean, velocity?: number): Promise<void> {
    if (disposed) return Promise.resolve();
    if (!dialog.open) unmount();
    if (!drag && presented === show && velocity === undefined) return settling;
    if (show) mount();
    if (!mounted) return Promise.resolve();
    const token = ++revision;
    presented = show;
    drag = undefined;
    // An explicit command (e.g. Escape) also ends any in-flight capture.
    // A release already cleared its own capture before calling us.
    if (velocity === undefined) {
      expand.cancel();
      collapse.cancel();
    }
    // Bound release momentum so a critically damped trajectory can approach
    // either endpoint without crossing it. Reversals inherit current velocity.
    const omega = 2 * Math.PI / settle.duration;
    const options = velocity === undefined ? {} : {
      initialVelocity: Math.max(-omega * motion.value, Math.min(velocity, omega * (1 - motion.value))),
    };
    settling = motion.animate(show ? 1 : 0, options).then(result => {
      if (result === "finished" && !show && token === revision) unmount();
    });
    return settling;
  }

  function pan(value: CoordinatedPan, opening: boolean) {
    if (value.axis !== "vertical" || disposed) return;
    if (!drag) {
      if (opening && value.translation.y >= 0) return;
      if (!opening && !mounted) return;
      mount();
      ++revision;
      // Fix the travel at pickup. Later viewport changes remeasure endpoints
      // without retroactively changing the amount already dragged.
      drag = { origin: motion.value, distance: Math.max(160, dialog.clientHeight * 0.58) };
    }
    motion.set(clamp(drag.origin - value.translation.y / drag.distance));
  }

  function release(value: CoordinatedPan, opening: boolean) {
    pan(value, opening);
    if (!drag) return;
    const velocity = -value.velocity.y / drag.distance;
    const projected = motion.value + 0.16 * velocity;
    void transition(projected >= (opening ? 0.36 : 0.64), velocity);
  }
  function cancel() {
    if (drag) void transition(presented, 0);
  }

  const expand = attachGestureCoordinator(trigger, {
    axis: "vertical",
    onPan: value => pan(value, true),
    onPanEnd: value => release(value, true),
    onCancel: cancel,
  });
  const pages = paging && attachPaging(destination, { ...paging, wheelOnly: true });
  const collapse = attachGestureCoordinator(dialog, {
    onPan(value, event) {
      if (value.axis === "horizontal") pages?.onPan(value, event);
      else pan(value, false);
    },
    onPanEnd(value, event) {
      if (value.axis === "vertical") return release(value, false);
      pages?.onPanEnd(value, event);
    },
    onCancel() {
      pages?.cancel();
      cancel();
    },
  });

  const show = () => { void transition(true); };
  function escape(event: Event) {
    event.preventDefault();
    void transition(false);
  }
  function closed() {
    // Native close events may arrive after a subsequent open.
    if (!dialog.open) unmount();
  }
  trigger.addEventListener("click", show);
  dialog.addEventListener("cancel", escape);
  dialog.addEventListener("close", closed);

  return {
    get isPresented() { return presented; },
    present: () => transition(true),
    dismiss: () => transition(false),
    dispose() {
      if (disposed) return;
      disposed = true;
      trigger.removeEventListener("click", show);
      dialog.removeEventListener("cancel", escape);
      dialog.removeEventListener("close", closed);
      unmount();
      expand.dispose();
      collapse.dispose();
      pages?.dispose();
      motion.dispose();
      layers?.dispose();
      updateCoverProgress(dialog,undefined);
      geometry.dispose();
    },
  };
}
