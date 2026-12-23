export interface ScrollEffectValue {
  /** Raw scrollTop in CSS pixels, including any elastic movement exposed by the browser. */
  readonly offset: number;
  /** Clamped to 0..1 across the configured start..end range. */
  readonly progress: number;
  /** Negative above the top, positive below the bottom. Assumes a top-origin scroller. */
  readonly overscroll: number;
  /** Signed CSS pixels per second. Zero at rest, on refresh and after long frame gaps. */
  readonly velocity: number;
}

export interface ScrollEffectOptions {
  /** Offset at progress 0, in CSS pixels. Defaults to 0. */
  start?: number;
  /** Offset at progress 1, in CSS pixels. Defaults to 120. May precede start. */
  end?: number;
}

export interface ScrollEffectHandle {
  /** Synchronously resample after a content or layout change. */
  refresh(): void;
  dispose(): void;
}

/**
 * Measure a vertical scroller immediately, then coalesce scroll and resize
 * events on its own window's animation clock. The callback decides what to
 * draw, including how to respect reduced motion. No polling while idle.
 */
export function attachScrollEffect(
  scroller: HTMLElement,
  update: (value: ScrollEffectValue) => void,
  { start = 0, end = 120 }: ScrollEffectOptions = {},
): ScrollEffectHandle {
  const span = end - start;
  if (!Number.isFinite(span) || span === 0) {
    throw new RangeError("Scroll effect offsets must define a finite, nonzero range");
  }
  const doc = scroller.ownerDocument, view = doc.defaultView;
  const target = doc.scrollingElement === scroller ? doc : scroller;
  let last: ScrollEffectValue | undefined;
  let lastTime = 0;
  let pending: number | undefined;
  let disposed = false;

  function measure(now: number, reset: boolean) {
    const offset = scroller.scrollTop;
    const progress = Math.min(1, Math.max(0, (offset - start) / span));
    const limit = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const overscroll = offset < 0 ? offset : Math.max(0, offset - limit);
    const dt = now - lastTime;
    const velocity = last && !reset && dt > 0 && dt <= 100
      ? (offset - last.offset) * 1000 / dt : 0;
    lastTime = now;
    if (last && last.offset === offset && last.overscroll === overscroll && last.velocity === velocity) return;
    last = { offset, progress, overscroll, velocity };
    update(last);
    // A trailing frame emits zero velocity even if scrollend arrives in the
    // same frame as scroll, or the browser never sends it.
    if (velocity !== 0) schedule();
  }

  function schedule() {
    if (disposed || pending !== undefined || !view?.requestAnimationFrame) return;
    pending = view.requestAnimationFrame(time => {
      pending = undefined;
      if (!disposed) measure(time, false);
    });
  }

  function refresh() {
    if (disposed) return;
    measure(view?.performance.now() ?? 0, true);
  }

  const observer = view?.ResizeObserver && new view.ResizeObserver(schedule);
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (pending !== undefined) view?.cancelAnimationFrame(pending);
    observer?.disconnect();
    target.removeEventListener("scroll", schedule);
    view?.removeEventListener("resize", schedule);
  }
  target.addEventListener("scroll", schedule, { passive: true });
  view?.addEventListener("resize", schedule);
  observer?.observe(scroller);
  try {
    refresh();
  } catch (error) {
    dispose();
    throw error;
  }
  return { refresh, dispose };
}
