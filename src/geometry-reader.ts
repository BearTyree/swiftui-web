/** Values are in CSS pixels. The frame is the visual border box in layout
 * viewport coordinates, including transforms. Insets are local intersections
 * with the device's unsafe bands. Leading/trailing follow horizontal RTL. */
export interface GeometryProxy {
  readonly size: { readonly width: number; readonly height: number };
  readonly frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly safeAreaInsets: {
    readonly top: number; readonly leading: number; readonly bottom: number; readonly trailing: number;
  };
  /** Lower viewport occlusion, e.g. a software keyboard. Separate from device insets. */
  readonly bottomObstruction: number;
}

const edges = ["top", "right", "bottom", "left"] as const;
const inset = (edge: typeof edges[number]) => `env(safe-area-inset-${edge}, 0px)`;

function obstruction(view: Window | null) {
  const viewport = view?.visualViewport;
  // A pinch-zoomed viewport is also smaller, but lifting controls on zoom
  // would move the user's target out from under their fingers.
  if (!view || !viewport || viewport.scale !== 1) return 0;
  return Math.max(0, view.innerHeight - viewport.height - viewport.offsetTop);
}

function watchViewport(view: Window | null, schedule: () => void) {
  const viewport = view?.visualViewport;
  view?.addEventListener("resize", schedule);
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);
  return () => {
    view?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
  };
}

/**
 * Expose viewport insets as --ui-safe-top/right/bottom/left and visual viewport
 * occlusion as --ui-bottom-obstruction. For a fixed footer use padding-bottom:
 * max(var(--ui-safe-bottom), var(--ui-bottom-obstruction)). Use viewport-fit=cover
 * for edge-to-edge layouts. This does not detect floating keyboards.
 */
export function attachSafeArea(element: HTMLElement): () => void {
  const { style, ownerDocument: { defaultView: view } } = element;
  const bottom = "--ui-bottom-obstruction";
  const keys = [...edges.map(edge => "--ui-safe-" + edge), bottom];
  const previous = keys.map(key => [key, style.getPropertyValue(key), style.getPropertyPriority(key)] as const);
  for (const edge of edges) style.setProperty("--ui-safe-" + edge, inset(edge));
  let disposed = false;
  function update() {
    const value = obstruction(view) + "px";
    if (value !== style.getPropertyValue(bottom)) style.setProperty(bottom, value);
  }
  update();
  const stop = watchViewport(view, update);
  return () => {
    if (disposed) return;
    disposed = true;
    stop();
    for (const [key, value, priority] of previous) style.setProperty(key, value, priority);
  };
}

// Resolve env() through actual computed padding. Share one out-of-flow probe
// between readers in a document and remove it when the final reader detaches.
const probes = new WeakMap<Document, { node: HTMLElement; count: number }>();
function acquireProbe(doc: Document) {
  if (!doc.defaultView || !doc.body) return;
  let probe = probes.get(doc);
  if (!probe) {
    const node = doc.createElement("div");
    node.setAttribute("aria-hidden", "true");
    node.style.cssText = `all:initial;position:fixed;top:0;left:0;width:0;height:0;
      visibility:hidden;pointer-events:none;contain:strict;padding:${edges.map(inset).join(" ")}`;
    doc.body.append(node);
    probe = { node, count: 0 };
    probes.set(doc, probe);
  }
  probe.count++;
  return probe;
}

function overlap(start: number, length: number, low: number, high: number) {
  return Math.max(0, Math.min(start + length, high) - Math.max(start, low));
}

function equal(a: GeometryProxy, b: GeometryProxy) {
  const x = a.safeAreaInsets, y = b.safeAreaInsets;
  return a.frame.x === b.frame.x && a.frame.y === b.frame.y &&
    a.size.width === b.size.width && a.size.height === b.size.height &&
    x.top === y.top && x.bottom === y.bottom && x.leading === y.leading && x.trailing === y.trailing &&
    a.bottomObstruction === b.bottomObstruction;
}

/**
 * Measure immediately and coalesce scroll, resize and viewport changes once
 * per animation frame. Call refresh() for transform-only motion or offsets
 * changed by siblings without a resize. No idle animation loop.
 */
export function attachGeometryReader(element: HTMLElement, onChange: (proxy: GeometryProxy) => void) {
  const doc = element.ownerDocument, view = doc.defaultView;
  const probe = acquireProbe(doc);
  let last: GeometryProxy | undefined;
  let pending: number | undefined;
  let disposed = false;
  function refresh() {
    if (disposed) return;
    const { x, y, width, height } = element.getBoundingClientRect();
    const padding = probe && view?.getComputedStyle(probe.node);
    const screenWidth = view?.innerWidth ?? 0, screenHeight = view?.innerHeight ?? 0;
    const top = overlap(y, height, 0, parseFloat(padding?.paddingTop ?? "0"));
    const bottom = overlap(y, height, screenHeight - parseFloat(padding?.paddingBottom ?? "0"), screenHeight);
    const left = overlap(x, width, 0, parseFloat(padding?.paddingLeft ?? "0"));
    const right = overlap(x, width, screenWidth - parseFloat(padding?.paddingRight ?? "0"), screenWidth);
    const rtl = view?.getComputedStyle(element).direction === "rtl";
    const next: GeometryProxy = {
      size: { width, height }, frame: { x, y, width, height },
      safeAreaInsets: { top, leading: rtl ? right : left, bottom, trailing: rtl ? left : right },
      bottomObstruction: obstruction(view),
    };
    if (!last || !equal(last, next)) {
      last = next;
      onChange(next);
    }
  }
  function schedule() {
    if (pending !== undefined || disposed || !view) return;
    pending = view.requestAnimationFrame(() => {
      pending = undefined;
      refresh();
    });
  }
  const observer = view?.ResizeObserver && new view.ResizeObserver(schedule);
  observer?.observe(element, { box: "border-box" });
  if (probe) observer?.observe(probe.node, { box: "border-box" });
  view?.addEventListener("scroll", schedule, true);
  const stop = watchViewport(view, schedule);
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (pending !== undefined) view?.cancelAnimationFrame(pending);
    observer?.disconnect();
    view?.removeEventListener("scroll", schedule, true);
    stop();
    if (probe && --probe.count === 0) {
      probe.node.remove();
      probes.delete(doc);
    }
  }
  try {
    refresh();
  } catch (error) {
    dispose();
    throw error;
  }
  return { refresh, dispose };
}
