import type { ColorScheme } from "./environment.js";
import { glassField, type GlassOptics } from "./optics.js";
import { glassInk, finishClearGlass, type GlassInk } from "./material.js";
import { createGlassGPU } from "./glass-gpu.js";
import { glassScatter, scatterKernel } from "./scatter.js";

/** The effect paints into a dedicated, CSS-sized 2D canvas behind the label.
 * Sources are unbordered, axis-aligned images in paint order. The same image
 * can feed multiple controls. CSS filters, scrims and DOM text are not read. */
export interface GlassEffectOptions extends GlassOptics {
  sources: readonly HTMLImageElement[];
  /** CSS corner radius. Defaults to a capsule. Match the clipping of the host. */
  radius?: number;
  /** Clear glass can share a WebGL 2 renderer. Canvas is the fallback.
   * Defaults to canvas. The output canvas always remains readable as 2D. */
  renderer?: "canvas" | "webgl2";
  /** For a black scrim over the image, supply the transmitted fraction at
   * the lens, from 0 to 1. Clear glass only. Defaults to 1. */
  backdropBrightness?: number | ((bounds: DOMRectReadOnly) => number);
  /** Samples per CSS px. Defaults to device scale capped at 2. */
  scale?: number;
  /** Transmission, 0 to 1. Clear glass uses a uniform amount inside the rim. */
  clarity?: number;
  /** Measured clear material by default. Light and dark are stylized CSS
   * treatments. Use "none" for a raw lens with a custom finish. */
  finish?: "clear" | "light" | "dark" | "none";
  /** Pin clear controls to a stable appearance while content moves. Dark
   * uses white ink, light uses black. Omit to adapt via onInkChange. */
  colorScheme?: ColorScheme;
  /** Apply the reported color to the controls. With no explicit scheme,
   * this opts into adaptive contrast. Null restores the fallback. */
  onInkChange?: (ink: GlassInk | null) => void;
  /** Default follows reduced transparency and increased contrast preferences. */
  reduceTransparency?: boolean;
}
export interface GlassEffectBinding {
  /** Backend used by the latest frame, including any fallback. */
  readonly renderer: "canvas" | "webgl2";
  /** Draw immediately. Call on animation frames while transforming the source.
   * Returns false when no readable source covers the lens, or after disposal. */
  render(): boolean;
  /** Drop listeners and clear the surface. */
  dispose(): void;
}

interface Texture {
  src: string;
  width: number;
  height: number;
  data?: Uint8ClampedArray;
}
const textures = new WeakMap<HTMLImageElement, Texture>();

const finishes = {
  light: "contrast(.9) brightness(1.28) blur(.96px)",
  dark: "saturate(1.25) brightness(.83) blur(.8px)",
};

// Only one conversion per decoded image, shared by all the controls over it.
// Unreadable cross-origin sources must leave the fallback usable.
function read(image: HTMLImageElement) {
  if (!image.complete || !image.naturalWidth) return;
  const src = image.currentSrc || image.src;
  const cached = textures.get(image);
  if (cached?.src === src) return cached;
  const buffer = image.ownerDocument.createElement("canvas");
  const ratio = Math.min(1, 2560 / Math.max(image.naturalHeight, image.naturalWidth));
  const width = buffer.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = buffer.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const texture: Texture = { src, width, height };
  const ctx = buffer.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  try {
    ctx.drawImage(image, 0, 0, width, height);
    texture.data = ctx.getImageData(0, 0, width, height).data;
  } catch {
    // Cache a failed read too. A fresh load can retry with a CORS-enabled URL.
  } finally {
    buffer.width = 0;
  }
  textures.set(image, texture);
  return texture;
}

// Computed edge offsets such as "right 12px" serialize as calc(100% - 12px).
function position(css: string | undefined, free: number) {
  const terms = css?.replace(/\s/g, "").match(/[+-]?(?:\d*\.)?\d+(?:%|px)/g);
  if (!terms) return free / 2;
  return terms.reduce((sum, term) =>
    sum + parseFloat(term) * (term.endsWith("%") ? free / 100 : 1), 0);
}

/** The same object-fit and positioning rules apply to images, video and canvas. */
export function fittedObject(style: CSSStyleDeclaration, rect: DOMRect, naturalWidth: number, naturalHeight: number) {
  const fit = style.objectFit;
  // object-fit happens before CSS transforms. Map its fitted rectangle
  // through both scale axes before intersecting the viewport.
  const layoutW = parseFloat(style.width) || rect.width;
  const layoutH = parseFloat(style.height) || rect.height;
  const sx = layoutW / naturalWidth;
  const sy = layoutH / naturalHeight;
  const factor = fit === "cover" ? Math.max(sx, sy) : fit === "none" ? 1 :
    Math.min(sx, sy, fit === "scale-down" ? 1 : Infinity);
  const w = fit === "fill" ? rect.width : naturalWidth * factor * rect.width / layoutW;
  const h = fit === "fill" ? rect.height : naturalHeight * factor * rect.height / layoutH;
  const [px, py] = style.objectPosition.match(/calc\([^)]+\)|\S+/g) ?? [];
  const x = rect.x + position(px, layoutW - w * layoutW / rect.width) * rect.width / layoutW;
  const y = rect.y + position(py, layoutH - h * layoutH / rect.height) * rect.height / layoutH;
  return { x, y, w, h };
}

function layer(image: HTMLImageElement, box: DOMRect, view: Window) {
  const rect = image.getBoundingClientRect();
  if (rect.top >= box.bottom || rect.bottom <= box.top ||
      rect.left >= box.right || rect.right <= box.left || !rect.width || !rect.height) return;
  const style = view.getComputedStyle(image);
  if (style.visibility !== "visible" || style.opacity === "0") return;
  const texture = read(image);
  if (!texture?.data) return;
  const { width, height, data } = texture;
  const fit = fittedObject(style, rect, image.naturalWidth, image.naturalHeight);
  const {w,h} = fit, x = fit.x - box.x, y = fit.y - box.y;
  return {
    left: Math.max(x, rect.left - box.x), top: Math.max(y, rect.top - box.y),
    right: Math.min(x + w, rect.right - box.x), bottom: Math.min(y + h, rect.bottom - box.y),
    x, y, scaleX: width / w, scaleY: height / h, width, height, data,
  };
}

export type GlassLayer = NonNullable<ReturnType<typeof layer>>;
type Layer = GlassLayer;
type Field = ReturnType<typeof glassField>;

// A page can have many small controls but only needs one GPU context.
// Create it on the first drawable frame and release it on last unmount.
interface SharedGPU {
  backend: ReturnType<typeof createGlassGPU>;
  users: number;
}
const contexts = new WeakMap<Document, SharedGPU>();
function acquire(doc: Document) {
  let shared = contexts.get(doc);
  if (!shared) {
    shared = { backend: createGlassGPU(doc), users: 0 };
    contexts.set(doc, shared);
  }
  shared.users++;
  return shared;
}

// The shader has two source slots and needs uninterrupted coverage.
// Gaps, unsupported shapes and more complex stacks use masked CPU scatter.
function covers(layers: Layer[], box: DOMRect) {
  if (layers.length > 2) return false;
  if (layers.some(l => l.left <= 0 && l.top <= 0 && l.right >= box.width && l.bottom >= box.height))
    return true;
  const [a, b] = layers;
  return !!a && !!b && Math.max(a.top, b.top) <= 0 && Math.min(a.bottom, b.bottom) >= box.height &&
    Math.min(a.left, b.left) <= 0 && Math.max(a.right, b.right) >= box.width &&
    Math.max(a.left, b.left) <= Math.min(a.right, b.right);
}

// Sample after displacement, including across the join in a moving strip.
// Bilinear reconstruction avoids nearest-neighbor shimmer at subpixel offsets.
function draw(surface: ImageData, field: Field, layers: Layer[], box: DOMRect, clearGlass: boolean, inkOnly = false) {
  const { width, height, offsets, highlights } = field;
  const dx = box.width / width, dy = box.height / height;
  const out = surface.data;
  let covered = false;
  // Both paths choose ink at the same sparse coordinates before scattering.
  // Avoid a blocking GPU readback just to choose a foreground color.
  const step = inkOnly ? 4 : 1;
  const xmax = inkOnly ? width * .94 : width, ymax = inkOnly ? height * .75 : height;
  for (let y = inkOnly ? height >> 2 : 0; y < ymax; y += step) {
    for (let x = inkOnly ? width >> 4 : 0; x < xmax; x += step) {
      const i = y * width + x;
      const u = (x + 0.5 + offsets[i * 2]!) * dx;
      const v = (y + 0.5 + offsets[i * 2 + 1]!) * dy;
      const p = i * 4;
      out[p + 3] = 0;
      for (let k = layers.length - 1; k >= 0; k--) {
        const l = layers[k]!;
        if (u < l.left || u >= l.right || v < l.top || v >= l.bottom) continue;
        const ax = Math.min(l.width - 1, Math.max(0, (u - l.x) * l.scaleX - 0.5));
        const ay = Math.min(l.height - 1, Math.max(0, (v - l.y) * l.scaleY - 0.5));
        const ix = ax | 0, iy = ay | 0;
        const fx = ax - ix, fy = ay - iy;
        const a = 4 * (iy * l.width + ix);
        const b = ix + 1 === l.width ? a : a + 4;
        const row = iy + 1 === l.height ? 0 : l.width * 4;
        // Clear glass adds its rim after scattering to keep the edge sharp.
        const light = clearGlass ? 0 : highlights[i]!;
        const gain = 1 - Math.abs(light), shine = Math.max(0, light) * 255;
        const d = l.data;
        for (let c = 0; c < 3; c++) {
          const n = d[a + c]! * (1 - fx) + d[b + c]! * fx;
          const s = d[a + row + c]! * (1 - fx) + d[b + row + c]! * fx;
          out[p + c] = (n * (1 - fy) + s * fy) * gain + shine;
        }
        out[p + 3] = 255;
        covered = true;
        break;
      }
    }
  }
  return covered;
}

/** Clear glass over explicit opaque image layers. Keep a readable CSS fallback
 * underneath and clip the canvas with the same radius as its host. */
export function attachGlassEffect(canvas: HTMLCanvasElement, options: GlassEffectOptions): GlassEffectBinding {
  return createGlassRenderer(canvas, options, true);
}

/** The automatic backdrop already schedules frames and tracks its sources. */
export function createGlassRenderer(canvas: HTMLCanvasElement, options: GlassEffectOptions, observe = false): GlassEffectBinding {
  const view = canvas.ownerDocument.defaultView;
  if (!view) throw new Error("Glass requires a window");
  if (options.scale !== undefined && (!Number.isFinite(options.scale) || options.scale <= 0))
    throw new RangeError("Glass scale must be positive and finite");
  const clarity = options.clarity ?? 1;
  if (!(clarity >= 0 && clarity <= 1)) throw new RangeError("Glass clarity must be between 0 and 1");
  const ctx = canvas.getContext("2d");
  const finish = options.finish ?? "clear";
  const stylized = finish === "light" || finish === "dark";
  const fixedInk = options.colorScheme === "dark" ? "white" : options.colorScheme === "light" ? "black" : undefined;
  const adaptive = !fixedInk && !!options.onInkChange;
  const control = adaptive || !!fixedInk;
  if (control && finish !== "clear") throw new TypeError("Foreground ink requires clear glass");
  const previousFilter = canvas.style.filter;
  const sources = [...options.sources];
  const queries = ["(prefers-reduced-transparency: reduce)", "(prefers-contrast: more)", "(forced-colors: active)"]
    .map(q => view.matchMedia(q));
  let field: Field | undefined;
  let surface: ImageData | undefined;
  let gpu: SharedGPU | undefined;
  let renderer: GlassEffectBinding["renderer"] = "canvas";
  let weights: Float64Array | undefined;
  const native = options.profile === "swiftUI" || (options.profile === undefined &&
    options.depth === undefined && options.refractiveIndex === undefined && options.bevel === undefined);
  let alpha: Uint8ClampedArray | undefined;
  let scatter: ReturnType<typeof glassScatter> | undefined;
  let foreground: GlassInk | null = null;
  let scale = 0, fieldRadius = -1;
  let frame = 0, disposed = false;

  function inkChanged(next: GlassInk | null) {
    if (foreground === next) return;
    foreground = next;
    options.onInkChange?.(next);
  }
  function clear() {
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    inkChanged(null);
    return false;
  }
  function render() {
    if (disposed || !ctx) return false;
    if (options.reduceTransparency ?? queries.some(query => query.matches)) return clear();
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height || box.bottom <= 0 || box.top >= view!.innerHeight ||
        box.right <= 0 || box.left >= view!.innerWidth) return clear();
    // Cap backing-store work even for an accidentally full-window layer.
    const next = Math.min(options.scale ?? Math.min(view!.devicePixelRatio, 2),
      Math.sqrt(512_000 / (box.width * box.height)), 4096 / Math.max(box.width, box.height));
    const width = Math.round(box.width * next), height = Math.round(box.height * next);
    if (!width || !height) return clear();
    const layers = sources.map(source => layer(source, box, view!)).filter((l): l is Layer => !!l);
    if (!layers.length) return clear();
    const radius = Math.min(options.radius ?? Infinity, Math.min(box.width, box.height) / 2);
    if (!field || !surface || scale !== next || field.width !== width || field.height !== height || radius !== fieldRadius) {
      scale = next;
      fieldRadius = radius;
      field = glassField(box.width, box.height, radius, scale, options, control);
      scatter = undefined;
      weights = undefined;
      if (clarity < 1) {
        alpha = new Uint8ClampedArray(width * height);
        for (let i = 0; i < alpha.length; i++) {
          // Light transmission must not follow the length of a refracted ray.
          // Only the thin specular edge can be brighter than the center.
          const rim = Math.max(0, field.highlights[i]!);
          alpha[i] = 255 * (clarity + (1 - clarity) * rim);
        }
      }
      canvas.width = field.width;
      canvas.height = field.height;
      surface = ctx.createImageData(field.width, field.height);
    }
    const factor = options.backdropBrightness;
    const brightness = typeof factor === "function" ? factor(box) : factor ?? 1;
    if (!(brightness >= 0 && brightness <= 1)) throw new RangeError("Backdrop brightness must be between 0 and 1");
    const pixels = surface.data;
    let ink: GlassInk | undefined = fixedInk;
    if (options.renderer === "webgl2" && native && finish === "clear" && covers(layers, box)) {
      gpu ??= acquire(canvas.ownerDocument);
      if (gpu.backend) {
        weights ??= scatterKernel(scale, control);
        if (adaptive) {
          draw(surface, field, layers, box, true, true);
          ink = glassInk(pixels, width, height, foreground ?? undefined, brightness);
        }
        if (gpu.backend.draw(ctx, field, layers, box, weights, clarity, ink, brightness)) {
          renderer = "webgl2";
          inkChanged(ink ?? null);
          return true;
        }
      }
    }
    renderer = "canvas";
    const visible = draw(surface, field, layers, box, finish === "clear");
    if (!visible) return clear();
    if (finish === "clear") {
      if (adaptive) ink = glassInk(pixels, width, height, foreground ?? undefined, brightness);
      scatter ??= glassScatter(width, height, scale, control);
      scatter(pixels);
      finishClearGlass(pixels, field.reflections ?? field.highlights, ink, brightness);
    }
    if (alpha) {
      for (let i = 0; i < alpha.length; i++) if (pixels[4*i+3]) pixels[4*i+3] = alpha[i]!;
    }
    ctx.putImageData(surface, 0, 0);
    inkChanged(ink ?? null);
    return visible;
  }
  function schedule() {
    if (!frame && !disposed) frame = view!.requestAnimationFrame(() => { frame = 0; render(); });
  }
  function loaded(event: Event) {
    textures.delete(event.currentTarget as HTMLImageElement);
    schedule();
  }
  function scrolled(event: Event) {
    // Scrolling a sibling list (or a sheet in front of a fixed control)
    // changes neither the backdrop nor the sampling geometry.
    const node = event.target;
    if (!(node instanceof view!.Element) || node.contains(canvas) || sources.some(image => node.contains(image))) {
      schedule();
    }
  }
  if (stylized) canvas.style.filter = finishes[finish];
  const observer = observe ? new view.ResizeObserver(schedule) : undefined;
  if (observer) {
    render();
    observer.observe(canvas);
    for (const source of sources) {
      observer.observe(source);
      source.addEventListener("load", loaded);
      source.addEventListener("error", loaded);
    }
    view.addEventListener("resize", schedule);
    view.addEventListener("scroll", scrolled, true);
    for (const media of queries) media.addEventListener("change", schedule);
  }
  return {
    get renderer() { return renderer; },
    render,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (frame) view.cancelAnimationFrame(frame);
      observer?.disconnect();
      for (const source of sources) {
        source.removeEventListener("load", loaded);
        source.removeEventListener("error", loaded);
      }
      view.removeEventListener("resize", schedule);
      view.removeEventListener("scroll", scrolled, true);
      for (const media of queries) media.removeEventListener("change", schedule);
      if (gpu && --gpu.users === 0) {
        gpu.backend?.dispose();
        contexts.delete(canvas.ownerDocument);
      }
      gpu = weights = scatter = alpha = surface = field = undefined;
      if (stylized) canvas.style.filter = previousFilter;
      clear();
    },
  };
}
