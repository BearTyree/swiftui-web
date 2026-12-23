export interface BackgroundExtensionOptions {
  /** Positioned, isolated side panes that receive the color behind their content. */
  readonly leading?: HTMLElement;
  readonly trailing?: HTMLElement;
  /** Vertical scroll container. Defaults to the document. */
  readonly scrollView?: HTMLElement;
  /** For a horizontal ScrollView, select the artwork within each item. */
  readonly artwork?: string;
  /** Strength at the common edge. The far side fades to transparent. */
  readonly opacity?: number;
  /** Blur radius in CSS pixels. */
  readonly blur?: number;
}

/**
 * Continue an Image or a horizontal strip of artwork into neighboring panes.
 * The painting layers copy image styles only. No text, IDs, focusable content
 * or event handlers are duplicated. Call refresh after changing the artwork
 * or moving a view without resizing it. Dispose before unmounting.
 */
export function backgroundExtensionEffect(source: HTMLElement, {
  leading, trailing, scrollView, artwork, opacity = .17, blur = 26,
}: BackgroundExtensionOptions) {
  const doc = source.ownerDocument, view = doc.defaultView;
  if (!view || (!leading && !trailing) || (leading && leading === trailing)) {
    throw new TypeError("Background extension requires a window and distinct side panes");
  }
  if (!Number.isFinite(blur) || blur < 0 || !Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    throw new RangeError("Expected a nonnegative blur and opacity between zero and one");
  }
  const scroll = scrollView && scrollView !== doc.scrollingElement ? scrollView : doc;
  const reduced = view.matchMedia("(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active)");
  const layer = (css: string) => {
    const node = doc.createElement("div");
    node.style.cssText = css;
    return node;
  };
  const panes = [leading, trailing].flatMap(host => {
    if (!host) return [];
    const veil = layer("position:absolute;inset:0;overflow:hidden;contain:strict;pointer-events:none;z-index:-1");
    veil.setAttribute("aria-hidden","true");
    veil.inert = true;
    veil.dataset.view = "BackgroundExtension";
    const strip = layer(`position:absolute;inset:0 auto auto 0;filter:blur(${blur}px) saturate(145%);opacity:${opacity}`);
    veil.append(strip);
    return [{host, veil, strip}];
  });
  for (const {host} of panes) {
    if (host.ownerDocument !== doc || source.contains(host) || host.contains(source)) {
      throw new TypeError("Background extension requires separate views in one document");
    }
  }
  let disposed = false;
  let frame: number | undefined;
  let dirty = true;
  const observers = new view.ResizeObserver(refresh);
  for (const {host, veil} of panes) {
    host.prepend(veil);
    observers.observe(host);
    host.addEventListener("scroll", schedule, {passive:true});
  }
  observers.observe(source);
  if (scrollView) observers.observe(scrollView);

  // Save layout at rest. Scrolling translates the cached layers together.
  function paint(bounds: DOMRect) {
    dirty = false;
    const rtl = view!.getComputedStyle(source).direction === "rtl";
    const items = artwork ? Array.from(source.querySelectorAll<HTMLElement>(artwork)) : [source];
    const horizontalOffset = source.scrollLeft;
    const tiles = items.map(item => {
      const rect = item.getBoundingClientRect();
      const style = view!.getComputedStyle(item);
      const image = item instanceof view!.HTMLImageElement;
      const tile = layer("position:absolute;top:0;left:0;width:100%;height:100%;background-repeat:no-repeat");
      if (artwork) {
        tile.style.width = rect.width + "px";
        tile.style.height = rect.height + "px";
        tile.style.left = (rect.left - bounds.left + horizontalOffset) + "px";
        tile.style.top = (rect.top - bounds.top) + "px";
      }
      if (image) {
        const url = item.currentSrc || item.src;
        if (url) tile.style.backgroundImage = "url(" + JSON.stringify(url) + ")";
        tile.style.backgroundPosition = style.objectPosition;
        tile.style.backgroundSize = style.objectFit === "contain" ? "contain" : "cover";
      } else {
        tile.style.backgroundImage = style.backgroundImage;
        tile.style.backgroundColor = style.backgroundColor;
        tile.style.backgroundSize = style.backgroundSize;
        tile.style.backgroundPosition = style.backgroundPosition;
      }
      return tile.style.cssText;
    });
    for (const {host, veil, strip} of panes) {
      const left = (host === leading) !== rtl;
      veil.style.maskImage = `linear-gradient(to ${left ? "right" : "left"},transparent 8%,#0008 65%,black)`;
      strip.style.height = bounds.height + "px";
      strip.style.width = artwork ? bounds.width + "px" : "100%";
      strip.style.left = left ? "auto" : "0";
      strip.style.right = left ? "0" : "auto";
      // Preserve the image layers when a split view animates its columns.
      while (strip.childElementCount > tiles.length) strip.lastElementChild!.remove();
      tiles.forEach((css, i) => {
        const previous = strip.children[i] as HTMLDivElement | undefined;
        if (!previous) strip.append(layer(css));
        else if (previous.style.cssText !== css) previous.style.cssText = css;
      });
    }
  }

  function render() {
    frame = undefined;
    if (disposed) return;
    const bounds = source.getBoundingClientRect();
    const modal = source.closest(":modal");
    const visible = !reduced.matches && bounds.width > 0 && bounds.height > 0;
    const offset = artwork ? source.scrollLeft : 0;
    const geometry = panes.map(({host}) => ({
      rect: host.getBoundingClientRect(), scroll: Math.max(0, host.scrollTop),
      active: visible && host.clientWidth > 0 && host.closest(":modal") === modal,
    }));
    if (dirty && geometry.some(p => p.active)) paint(bounds);
    panes.forEach(({veil,strip}, index) => {
      const {active,rect,scroll} = geometry[index]!;
      veil.hidden = !active;
      if (!active) return;
      veil.style.transform = `translateY(${scroll}px)`;
      strip.style.transform = `translate(${offset}px,${bounds.top - rect.top}px) scaleX(-1)`;
    });
  }
  function schedule() {
    if (!disposed && frame === undefined) frame = view!.requestAnimationFrame(render);
  }
  function refresh() {
    if (disposed) return;
    if (frame !== undefined) view!.cancelAnimationFrame(frame);
    dirty = true;
    render();
  }
  const changes = new view.MutationObserver(() => { dirty = true; schedule(); });
  changes.observe(source, {childList:!!artwork, subtree:!!artwork, attributes:true,
    attributeFilter:["src", "srcset", "class"]});
  for (const {host} of panes) changes.observe(host, {attributes:true, attributeFilter:["open"]});
  reduced.addEventListener("change", schedule);
  source.addEventListener("load", refresh, true);
  if (artwork) source.addEventListener("scroll", schedule, {passive:true});
  scroll.addEventListener("scroll", schedule, {passive:true});
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame !== undefined) view!.cancelAnimationFrame(frame);
    changes.disconnect();
    observers.disconnect();
    source.removeEventListener("load", refresh, true);
    source.removeEventListener("scroll", schedule);
    scroll.removeEventListener("scroll", schedule);
    reduced.removeEventListener("change", schedule);
    for (const {host,veil} of panes) {
      host.removeEventListener("scroll", schedule);
      veil.remove();
    }
  }
  try { refresh(); } catch (error) { dispose(); throw error; }
  return {refresh, dispose};
}
