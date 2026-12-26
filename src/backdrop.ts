import { containerCSS, glassSources } from "./group-material.js";
import { unionOffsets, unionContour, setUnionContour } from "./group-optics.js";
import { attachArtworkBackdrop } from "./artwork-backdrop.js";
import { glassField } from "./optics.js";
import { drawGlassContour, glassRadii } from "./glass-contour.js";
import { observeCornerRadius, readCornerRadii } from "./automatic-corners.js";
import { attachGlassInteraction } from "./glass-interaction.js";
import { createGlassContrast } from "./glass-contrast.js";
import type { RoundedCornerStyle } from "./geometry.js";

const svgNS = "http://www.w3.org/2000/svg";
const frost = "blur(var(--glass-blur, 10px)) saturate(var(--glass-saturation, 145%))";
let nextId = 0;

// Red and green encode signed sampling offsets. The canvas contains only
// the shape of the lens. The browser composites the live backdrop itself.
function displacement(host:HTMLElement, canvas: HTMLCanvasElement, width: number, height: number, radius: number, dpr: number, cornerStyle?: RoundedCornerStyle) {
  const scale = Math.min(dpr, 2, 2048 / Math.max(width, height), Math.sqrt(256_000 / (width * height)));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  const offsets = unionOffsets(host,w,h);
  const field = offsets ? {width:w,height:h,offsets} :
    glassField(width, height, radius, scale, cornerStyle ? {cornerStyle} : {});
  if (!field.width || !field.height) return;
  if (canvas.width !== field.width) canvas.width = field.width;
  if (canvas.height !== field.height) canvas.height = field.height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const map = context.createImageData(field.width, field.height);
  // feDisplacementMap samples at (channel / 255 - .5) * scale, in CSS px.
  const span = 80;
  const encode = 255 / (span * scale);
  for (let i = 0, p = 0; i < field.offsets.length; i += 2, p += 4) {
    map.data[p] = 127.5 + field.offsets[i]! * encode;
    map.data[p + 1] = 127.5 + field.offsets[i + 1]! * encode;
    map.data[p + 3] = 255;
  }
  context.putImageData(map, 0, 0);
  return { url: canvas.toDataURL(), span };
}

export interface GlassBackdropOptions {
  /** Uniform radius in CSS pixels. Overrides the surface's CSS corners.
   * The default surface is a capsule, or a circle when square. */
  radius?: number;
  /** Defaults to continuous corners, with circles for square, full-radius controls. */
  cornerStyle?: RoundedCornerStyle;
  /** Darkening for directly sampled artwork, in [0,1]. */
  tint?: number;
  /** Optionally narrow discovery to this scrolling backdrop. */
  content?: HTMLElement | ShadowRoot;
  /** Choose the calibrated photo lens for clear glass. */
  material?: "clear" | "regular";
  /** Optional image selector. Set false to rely solely on browser compositing. */
  artwork?: string | false;
}

/** Refract the DOM behind a floating control, following its CSS radius
 * unless overridden. Supply the tint, rim and accessibility colors
 * in CSS. --glass-blur and --glass-saturation tune the underlying material. */
export function attachGlassBackdrop(host: HTMLElement, options: GlassBackdropOptions = {}) {
  return bindBackdrop(host,host,options);
}

function bindBackdrop(host: HTMLElement, paint: HTMLElement, options: GlassBackdropOptions) {
  const {radius, artwork, content, tint, cornerStyle} = options;
  const doc = host.ownerDocument;
  const view = doc.defaultView;
  if (!view) throw new Error("Glass requires a window");
  if (radius !== undefined && (!Number.isFinite(radius) || radius < 0)) {
    throw new RangeError("Glass radius must be finite and nonnegative");
  }
  // Engines exposing the prefixed backdrop API also parse url() but can
  // drop the entire filter chain when it contains an SVG reference.
  const prefixed = view.CSS.supports("-webkit-backdrop-filter", "blur(1px)");
  const property = view.CSS.supports("backdrop-filter", "blur(1px)") ? "backdrop-filter" : "-webkit-backdrop-filter";
  // Gecko parses SVG references here but drops the entire filter chain at paint.
  const refract = !prefixed && !view.CSS.supports("-moz-appearance", "none") &&
    view.CSS.supports(property, "blur(1px) url(#lens)") &&
    typeof view.SVGFEDisplacementMapElement === "function";
  // Cache physical, untransformed dimensions. Style changes (including a
  // running radius transition) need no layout read after the initial bind.
  let width = paint.offsetWidth, height = paint.offsetHeight;
  let css = radius === undefined ? readCornerRadii(view.getComputedStyle(host)) : undefined;
  let currentRadius = 0, lastShape = "";
  let ownedContour: object | undefined;
  function releaseContour() {
    if (ownedContour && ownedContour === unionContour(host)) setUnionContour(host,"",width,height);
    ownedContour = undefined;
  }
  function updateShape() {
    // Bare backdrops supply their own CSS. Preserve their historical
    // capsule fallback when the host has no radius of its own.
    const bare = paint === host && css?.[0] === "0px" && !host.style.borderRadius && !host.style.borderTopLeftRadius;
    const radii = radius ?? (css?.[0] && !bare ? glassRadii(css,width,height) : 99999);
    const key = typeof radii === "number" ? [width,height,Math.min(radii,width/2,height/2)].join("/")
      : [width,height,radii.topLeading,radii.topTrailing,radii.bottomTrailing,radii.bottomLeading].join("/");
    if (key === lastShape && (!ownedContour || ownedContour === unionContour(host))) return false;
    lastShape = key;
    currentRadius = typeof radii === "number" ? radii : radii.topLeading;
    if (paint !== host) {
      const path = width && height ? drawGlassContour(paint,width,height,radii,cornerStyle) : "";
      if (path) {
        setUnionContour(host,path,width,height);
        ownedContour = unionContour(host);
      } else releaseContour();
    }
    return true;
  }
  // Install the same path before either optical renderer samples its first frame.
  updateShape();
  let pixels: ReturnType<typeof attachArtworkBackdrop> | undefined;
  try {
    if (artwork !== false) pixels = attachArtworkBackdrop(host,{
      ...(content === undefined ? {} : {content}),
      ...(options.material === undefined ? {} : {material:options.material}),
      ...(artwork === undefined ? {} : {artwork}),
      ...(tint === undefined ? {} : {tint}),
      radius:currentRadius,
      ...(cornerStyle === undefined ? {} : {cornerStyle}),
    },paint);
  } catch (error) { releaseContour(); throw error; }
  const previous = paint.style.getPropertyValue(property);
  const priority = paint.style.getPropertyPriority(property);
  const preferences = view.matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
  const solid = artwork === false && paint !== host ? createGlassContrast(host,paint) : undefined;
  let svg: SVGSVGElement | undefined;
  let image: SVGFEImageElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let timer: number | undefined;
  let disposed = false;
  let lastLens = "";

  function restore() {
    paint.style.setProperty(property, previous, priority);
    svg?.remove();
    svg = image = undefined;
    lastLens = "";
    lastContour = undefined;
  }
  let lastContour:object | undefined;
  const refreshLens = () => {
    if (disposed) return;
    view.clearTimeout(timer);
    if (preferences.matches) return restore();
    if (!refract) {
      paint.style.setProperty(property, frost);
      return;
    }
    const dpr = view.devicePixelRatio;
    const key = lastShape + "@" + dpr;
    const contour = unionContour(host);
    if (key === lastLens && lastContour === contour) return;
    lastContour = contour;
    lastLens = key;
    if (!svg) paint.style.setProperty(property, frost);
    if (!width || !height) return;
    canvas ??= doc.createElement("canvas");
    const lens = displacement(host,canvas, width, height, currentRadius, dpr, cornerStyle);
    if (!lens) return;
    // Keep the same filter reference and backing canvas across resizes and
    // transitions. Replacing the filter would expose a frame of plain blur.
    if (image) {
      image.setAttribute("href",lens.url);
      return;
    }
    const root = host.getRootNode();
    const container = root instanceof view.ShadowRoot ? root : doc.body ?? doc.documentElement;
    svg = doc.createElementNS(svgNS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
    const filter = doc.createElementNS(svgNS, "filter");
    do { filter.id = `swift-glass-${++nextId}`; } while (container.querySelector(`#${filter.id}`));
    filter.setAttribute("color-interpolation-filters", "sRGB");
    filter.setAttribute("x", "0%");
    filter.setAttribute("y", "0%");
    filter.setAttribute("width", "100%");
    filter.setAttribute("height", "100%");
    image = doc.createElementNS(svgNS, "feImage");
    image.setAttribute("preserveAspectRatio", "none");
    image.setAttribute("result", "map");
    const bend = doc.createElementNS(svgNS, "feDisplacementMap");
    bend.setAttribute("in", "SourceGraphic");
    bend.setAttribute("in2", "map");
    bend.setAttribute("xChannelSelector", "R");
    bend.setAttribute("yChannelSelector", "G");
    bend.setAttribute("scale", String(lens.span));
    filter.append(image, bend);
    svg.append(filter);
    container.append(svg);
    // Keep blur alone if the page blocks data images.
    const preload = new view.Image();
    preload.addEventListener("load", () => {
      if (filter.parentNode === svg) paint.style.setProperty(property, `${frost} url(#${filter.id})`);
    }, { once: true });
    image.setAttribute("href", lens.url);
    preload.src = lens.url;
  };
  const draw = (resizing = false, force = false) => {
    if (disposed) return;
    const before = currentRadius, contour = ownedContour;
    if (!updateShape() && !force) return;
    if (before !== currentRadius) pixels?.refresh(currentRadius);
    if (force || (before === currentRadius && contour !== ownedContour)) pixels?.refresh();
    // A running layout animation can stretch an installed SVG map. Keep
    // the live rim and silhouette exact, then settle the map at full scale.
    if (resizing && svg) {
      view.clearTimeout(timer);
      timer = view.setTimeout(refreshLens, 80);
    } else refreshLens();
  };
  const observer = view.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (!entry || disposed) return;
    const size = entry.borderBoxSize?.[0];
    if (paint === host && size) {
      const vertical = /^(vertical|sideways)/.test(view.getComputedStyle(host).writingMode);
      width = vertical ? size.blockSize : size.inlineSize;
      height = vertical ? size.inlineSize : size.blockSize;
    } else {
      width = entry.contentRect.width;
      height = entry.contentRect.height;
    }
    draw(true);
  });
  const corners = radius === undefined ? observeCornerRadius(host, value => {
    if (value.every((corner,i) => corner === css?.[i])) return;
    css = value;
    draw();
  }) : undefined;
  const preferenceChanged = () => { solid?.fallback(); refreshLens(); };
  observer?.observe(paint, { box: "border-box" });
  preferences.addEventListener("change", preferenceChanged);
  solid?.fallback();
  refreshLens();
  return {
    refresh() {
      if (disposed) return;
      width = paint.offsetWidth;
      height = paint.offsetHeight;
      if (radius === undefined) css = readCornerRadii(view.getComputedStyle(host));
      solid?.fallback();
      draw(!!unionContour(host),true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pixels?.dispose();
      releaseContour();
      solid?.dispose();
      observer?.disconnect();
      corners?.dispose();
      view.clearTimeout(timer);
      preferences.removeEventListener("change", preferenceChanged);
      restore();
    },
  };
}

export interface GlassSurfaceOptions extends GlassBackdropOptions {
  /** Override automatic interaction for this control. */
  interactive?: boolean;
}
export const glassSurfaceCSS = containerCSS + `
:where([data-glass]) {
  position:relative; isolation:isolate; border-radius:99999px;
  --glass-blur:8px; --glass-saturation:145%;
  --ui-glass-ink:initial;
  color:var(--glass-ink,var(--ui-glass-ink,white));
  background:transparent; box-shadow:0 3px 12px #0002;
}
:where(button[data-glass]) { --ui-button-radius:99999px }
:where([data-glass="clear"]) {
  --glass-tint:#ffffff19;
  --glass-rim-top:#ffffff94; --glass-rim-shoulder:#ffffff40;
  --glass-rim-side:#09091170; --glass-rim-bottom:#ffffff8c;
}
:where([data-view="GlassSurface"]) {
  display:var(--glass-display,block); position:absolute; inset:0; pointer-events:none; z-index:-1;
  box-sizing:border-box; padding:0; border:0;
  transform:var(--ui-glass-deformation,none);
  background:var(--glass-tint,#30303385);
}
/* Chromium can filter a rectangular backdrop outside the path clip.
   Bound its sampling layer too, leaving the continuous path in charge
   of the final edge. Joined surfaces have their own union contour. */
:where([data-glass] > [data-view="GlassSurface"]) {
  border-radius:var(--ui-glass-shoulders,0);
}
:where([data-view="GlassSurface"])::before,
:where([data-view="GlassSurface"])::after {
  content:""; position:absolute; inset:0; pointer-events:none;
}
:where([data-view="GlassSurface"])::before {
  background:var(--ui-glass-light,none),linear-gradient(to bottom,#ffffff12,transparent 11%,transparent 89%,#ffffff12);
}
/* Use the existing underlay for soft edge shading. The only visible
   boundary is the continuous rim above it. Joined controls share one edge. */
:where([data-glass="clear"]:not([data-ui-joined]) > [data-view="GlassSurface"])::before {
  border-radius:var(--ui-glass-shoulders,0);
  box-shadow:inset 0 0 5px #0404096b;
}
:where([data-view="GlassSurface"])::after {
  clip-path:var(--ui-glass-rim,inset(50%));
  mask-image:var(--ui-edge-light,none);
  background:var(--ui-glass-glint,none),linear-gradient(to bottom,var(--glass-rim-top,#ffffff2e),
    var(--glass-rim-shoulder,#ffffff16) 12%,var(--glass-rim-side,#ffffff0e) 43%,
    var(--glass-rim-side,#ffffff0e) 57%,var(--glass-rim-shoulder,#ffffff16) 88%,
    var(--glass-rim-bottom,#ffffff2e));
}
/* Live clear controls already contain the reflected media. Keep the
   interactive light and fall back to the CSS rim if sampling stops. */
:where([data-view="GlassSurface"]:has(> canvas[data-ui-reflections]:not([hidden])))::before {
  background:var(--ui-glass-light,none);
  box-shadow:inset 0 0 1px #0004;
}
:where([data-view="GlassSurface"]:has(> canvas[data-ui-reflections]:not([hidden])))::after {
  background:var(--ui-glass-glint,none);
}
@media (prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active) {
  [data-glass] { box-shadow:none }
  [data-view="GlassSurface"] { background:var(--glass-solid,#303032) }
  [data-view="GlassSurface"]::before, [data-view="GlassSurface"]::after { display:none }
}
`;
const styles = new WeakMap<Node,{element:HTMLStyleElement; count:number}>();

// A shorthand can contain an unresolved var(), or be absent because the
// author set only one corner. Preserve either form and its priority.
function overrideRadius(style: CSSStyleDeclaration, radius: number) {
  const names = style.borderRadius ? ["border-radius"] : [
    "border-top-left-radius","border-top-right-radius","border-bottom-right-radius","border-bottom-left-radius",
  ];
  const previous = names.map(name => ({
    name,value:style.getPropertyValue(name),priority:style.getPropertyPriority(name),
  }));
  style.setProperty("border-radius",radius + "px","important");
  const applied = style.borderRadius;
  return () => {
    // A framework render may have replaced the inline style in the meantime.
    if (style.borderRadius !== applied || style.getPropertyPriority("border-radius") !== "important") return;
    for (const {name,value,priority} of previous) style.setProperty(name,value,priority);
  };
}

/** Complete glass treatment shared by DOM views and framework adapters. */
export function attachGlassSurface(host:HTMLElement, options:GlassSurfaceOptions = {}) {
  if (options.cornerStyle !== undefined && options.cornerStyle !== "circular" && options.cornerStyle !== "continuous") {
    throw new RangeError("Unknown glass corner style");
  }
  if (options.radius !== undefined && (!Number.isFinite(options.radius) || options.radius < 0)) {
    throw new RangeError("Invalid glass radius");
  }
  const root = host.getRootNode();
  const container = "host" in root ? root as ShadowRoot : host.ownerDocument.head;
  const previous = host.getAttribute("data-glass");
  const previousStyle = host.dataset.uiCornerStyle;
  let entry = styles.get(container);
  if (!entry) {
    const element = host.ownerDocument.createElement("style");
    element.textContent = glassSurfaceCSS;
    container.prepend(element);
    styles.set(container,entry={element,count:0});
  }
  entry.count++;
  host.dataset.glass = options.material ?? "regular";
  if (options.cornerStyle) host.dataset.uiCornerStyle = options.cornerStyle;
  const restoreRadius = options.radius === undefined ? undefined : overrideRadius(host.style,options.radius);
  const paint = host.ownerDocument.createElement("div");
  paint.dataset.view = "GlassSurface";
  paint.setAttribute("aria-hidden","true");
  host.prepend(paint);
  // A framework can replace all children when a label changes. Preserve
  // this one presentation layer without moving any of the app's nodes.
  const children = new host.ownerDocument.defaultView!.MutationObserver(() => {
    if (paint.parentNode !== host) host.prepend(paint);
  });
  children.observe(host, {childList:true});
  let disposed = false;
  let interaction: ReturnType<typeof attachGlassInteraction> | undefined;
  function restore() {
    children.disconnect();
    glassSources.delete(host);
    interaction?.dispose();
    paint.remove();
    if (--entry!.count === 0) {
      entry!.element.remove();
      styles.delete(container);
    }
    if (previous === null) delete host.dataset.glass;
    else host.dataset.glass = previous;
    if (options.cornerStyle && options.cornerStyle === host.dataset.uiCornerStyle) {
      if (previousStyle === undefined) delete host.dataset.uiCornerStyle;
      else host.dataset.uiCornerStyle = previousStyle;
    }
    restoreRadius?.();
  }
  try {
    interaction = attachGlassInteraction(host,options.interactive);
    const backdrop = bindBackdrop(host,paint,options);
    glassSources.set(host,{...options});
    return {
      refresh:backdrop.refresh,
      dispose() {
        if (disposed) return;
        disposed = true;
        backdrop.dispose();
        restore();
      }
    };
  } catch (error) { restore(); throw error; }
}
