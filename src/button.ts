import { attachMotion, type MotionBinding } from "./motion.js";
import { Spring } from "./spring.js";

export interface ButtonStyleOptions {
  /** Scale at full pressure. Defaults to 0.96. */
  readonly pressedScale?: number;
}

const down = Spring.smooth({ duration: 0.18 });
const up = Spring.snappy({ duration: 0.28 });

/**
 * Give a native button or link spring feedback without handling activation.
 * The scale channel is owned only during a press and its release animation.
 * Call the returned function on unmount.
 */
export function attachButtonStyle(element: HTMLElement, { pressedScale = 0.96 }: ButtonStyleOptions = {}): () => void {
  if (!Number.isFinite(pressedScale) || pressedScale <= 0) {
    throw new RangeError("pressedScale must be finite and positive");
  }
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  const reduce = view?.matchMedia?.("(prefers-reduced-motion: reduce)");
  let interaction: AbortController | undefined;
  let motion: MotionBinding | undefined;

  function reset() {
    interaction?.abort();
    interaction = undefined;
    reduce?.removeEventListener("change", reset);
    motion?.dispose();
    motion = undefined;
  }

  function begin(event: PointerEvent | KeyboardEvent) {
    if (event.defaultPrevented || reduce?.matches || pressedScale === 1 ||
        (interaction && !interaction.signal.aborted) ||
        element.matches(":disabled") || element.closest('[inert], [aria-disabled="true"]')) return;
    if ("pointerId" in event) {
      if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    } else {
      if (event.target !== element || event.repeat || event.isComposing || event.metaKey ||
          event.altKey || event.ctrlKey || (event.key !== "Enter" && event.key !== " ")) return;
      if (event.key === " " && element.matches("a[href]")) return;
    }

    // Watch the preference directly so enabling Reduce Motion also unpresses
    // a stationary contact and restores the original scale declaration.
    motion ??= attachMotion(element, { property: "scale", initialValue: 1, accessibilityReduceMotion: false });
    reduce?.addEventListener("change", reset);
    void motion.animate(pressedScale, { spring: down });
    const press = new (view?.AbortController ?? AbortController)();
    interaction = press;
    const options = { signal: press.signal, passive: true };
    const capture = { ...options, capture: true };

    function release(completed: boolean) {
      if (press.signal.aborted || !motion) return;
      press.abort();
      // A fast tap can finish before the first animation frame. Give it a
      // short impulse, otherwise inherit the current spring's velocity.
      const pendingTap = completed && motion.sample().value === 1;
      const target = pendingTap ? { initialVelocity: (pressedScale - 1) * 36 }
        : completed ? {} : { initialVelocity: 0 };
      void motion.animate(1, { spring: up, ...target }).then(() => {
        if (interaction === press) reset();
      });
    }
    const cancel = () => release(false);
    element.addEventListener("blur", cancel, options);
    view?.addEventListener("blur", cancel, options);
    doc.addEventListener("scroll", cancel, capture);
    if ("pointerId" in event) {
      const { pointerId, clientX, clientY } = event;
      const end = (e: PointerEvent) => {
        if (e.pointerId === pointerId) release(e.type === "pointerup");
      };
      element.addEventListener("pointerleave", end, options);
      element.addEventListener("lostpointercapture", end, options);
      doc.addEventListener("pointerup", end, capture);
      doc.addEventListener("pointercancel", end, capture);
      doc.addEventListener("pointermove", e => {
        if (e.pointerId === pointerId && Math.hypot(e.clientX - clientX, e.clientY - clientY) >= 10) cancel();
      }, capture);
    } else {
      const { key } = event;
      element.addEventListener("keyup", e => { if (e.key === key) release(true); }, options);
    }
    if (view?.MutationObserver) {
      const observer = new view.MutationObserver(() => {
        if (element.matches(':disabled, [aria-disabled="true"], [inert]')) cancel();
      });
      observer.observe(element, { attributeFilter: ["disabled", "aria-disabled", "inert"] });
      press.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    }
  }
  element.addEventListener("pointerdown", begin, { passive: true });
  element.addEventListener("keydown", begin, { passive: true });
  return () => {
    element.removeEventListener("pointerdown", begin);
    element.removeEventListener("keydown", begin);
    reset();
  };
}
