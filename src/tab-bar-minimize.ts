import { attachScrollEffect, type ScrollEffectHandle } from "./scroll-effect.js";

export interface TabBarMinimizeOptions {
  readonly behavior?: "onScrollDown" | "never";
  /** Minimize only in matching layouts. Defaults to (max-width:760px). */
  readonly compactQuery?: string;
  /** Travel in CSS pixels from the last low point before minimizing. */
  readonly minimizeDistance?: number;
  /** Travel in CSS pixels from the last high point before expanding. */
  readonly expandDistance?: number;
  readonly onChange?: (minimized: boolean) => void;
}

export interface TabBarMinimizeBinding {
  readonly isMinimized: boolean;
  /** Reveal the tabs and discard any partial travel. */
  expand(): void;
  dispose(): void;
}

/**
 * Apply data-minimized to the shared tab bar and accessory container.
 * Layout and animation stay with the host, preserving focus and native
 * scrolling. The two travel thresholds filter small direction changes.
 */
export function attachTabBarMinimizeBehavior(
  scrollView: HTMLElement, host: HTMLElement,
  { behavior = "onScrollDown", compactQuery = "(max-width:760px)",
    minimizeDistance = 36, expandDistance = 14, onChange }: TabBarMinimizeOptions = {},
): TabBarMinimizeBinding {
  const view = scrollView.ownerDocument.defaultView;
  if (!view || scrollView.ownerDocument !== host.ownerDocument)
    throw new TypeError("The tab bar and scroll view must share a window");
  if (![minimizeDistance, expandDistance].every(value => Number.isFinite(value) && value > 0))
    throw new RangeError("Tab bar travel distances must be positive and finite");
  const previous = host.getAttribute("data-minimized");
  const compact = behavior === "onScrollDown" ? view.matchMedia(compactQuery) : undefined;
  let effect: ScrollEffectHandle | undefined;
  let minimized = false, disposed = false, anchor = 0;
  host.removeAttribute("data-minimized");

  function set(next: boolean, position: number) {
    anchor = position;
    if (minimized === next) return;
    minimized = next;
    host.toggleAttribute("data-minimized", next);
    onChange?.(next);
  }
  function expand() {
    if (disposed) return;
    const bottom = scrollView.scrollHeight - scrollView.clientHeight;
    set(false, Math.max(0, Math.min(scrollView.scrollTop, bottom)));
  }
  function layout() {
    effect?.dispose();
    effect = undefined;
    expand();
    if (!compact?.matches || disposed) return;
    effect = attachScrollEffect(scrollView, ({ offset, overscroll }) => {
      // Rubber-band travel and its rebound cancel out at both boundaries.
      const y = offset - overscroll;
      if (y <= 0) set(false, 0);
      else if (minimized) {
        anchor = Math.max(anchor, y);
        if (anchor - y >= expandDistance) set(false, y);
      } else {
        anchor = Math.min(anchor, y);
        if (y - anchor >= minimizeDistance) set(true, y);
      }
    });
  }
  layout();
  compact?.addEventListener("change", layout);
  return {
    get isMinimized() { return minimized; },
    expand,
    dispose() {
      if (disposed) return;
      disposed = true;
      effect?.dispose();
      compact?.removeEventListener("change", layout);
      if (previous === null) host.removeAttribute("data-minimized");
      else host.setAttribute("data-minimized", previous);
    },
  };
}
