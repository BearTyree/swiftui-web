import { unionOffsets, unionContour } from "./group-optics.js";
import { attachGlassContour } from "./glass-contour.js";
import type { RoundedCornerStyle } from "./geometry.js";
import { glassField } from "./optics.js";
import { glassScatter } from "./scatter.js";
import { finishClearGlass } from "./material.js";
import { createGlassRenderer, fittedObject, type GlassEffectBinding, type GlassEffectOptions } from "./glass.js";
import { createGlassContrast } from "./glass-contrast.js";
import { paintGradient } from "./glass-gradient.js";

export interface ArtworkBackdropOptions {
  /** Optional subtree containing the imagery. Defaults to the page. */
  readonly content?: HTMLElement | ShadowRoot;
  /** Use the calibrated clear lens over photographs. */
  readonly material?: "clear" | "regular";
  /** Restrict discovery to these image, video, canvas or CSS background elements. */
  readonly artwork?: string;
  /** Darkening applied to the artwork, in [0,1]. */
  readonly tint?: number;
  /** Radius in CSS pixels. Defaults to a capsule. */
  readonly radius?: number;
  readonly cornerStyle?: RoundedCornerStyle;
}

// All controls over the same content share one discovery pass. Scrolling
// reads only nearby image boxes, never every element on the page.
const collections = new WeakMap<HTMLElement | ShadowRoot, ReturnType<typeof discover>>();
const controls = new WeakSet<HTMLElement>();
const background = /url\(["']?([^"')]+)["']?\)/;
const videoEvents = ["loadeddata","playing","pause","seeked","emptied","resize","error"];
function decoration(node: HTMLElement) {
  return node.dataset.view === "ArtworkBackdrop" || node.dataset.view === "GlassSurface";
}
function discover(content: HTMLElement | ShadowRoot) {
  const doc = content.ownerDocument;
  const view = doc.defaultView!;
  const visible = new Set<HTMLElement>();
  const sources = new Set<HTMLElement>();
  const tiles = new WeakMap<HTMLElement,{key:string, texture:HTMLCanvasElement | undefined}>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const resized = new view.ResizeObserver(notify);
  const unreadable = new WeakSet<HTMLElement>();
  const videoChanged = (event: Event) => {
    if (!(event.target instanceof view.HTMLVideoElement)) return;
    if (event.type === "loadeddata") unreadable.delete(event.target);
    notify();
  };
  // A compositor animation changes geometry without firing scroll, resize
  // or per-frame mutations. Track only animations of the lens or its scene.
  const moving = new Map<Animation,HTMLElement>();
  const track = (target:HTMLElement) => {
    if (!target.getAnimations) return;
    for (const animation of target.getAnimations()) {
      if (animation.playState === "running") moving.set(animation,target);
    }
  };
  const started = (event:Event) => {
    if (event.target instanceof view.HTMLElement && !decoration(event.target)) {
      track(event.target);
      if (moving.size) notify();
    }
  };
  const forget = (node: HTMLElement) => {
    if (sources.delete(node)) resized.unobserve(node);
  };
  const classify = (node: HTMLElement) => {
    if (node instanceof view.HTMLImageElement || node instanceof view.HTMLCanvasElement ||
        node instanceof view.HTMLVideoElement || /url\(|-gradient\(/.test(view.getComputedStyle(node).backgroundImage)) {
      if (!sources.has(node)) resized.observe(node);
      sources.add(node);
    } else forget(node);
    track(node);
  };
  const observer = new view.IntersectionObserver(entries => {
    for (const entry of entries) {
      const item = entry.target as HTMLElement;
      if (entry.isIntersecting && content.contains(item)) {
        visible.add(item);
        classify(item);
      } else {
        visible.delete(item);
        forget(item);
      }
    }
    notify();
  }, {rootMargin:"128px"});
  const watch = (node: Node, add: boolean) => {
    if (!(node instanceof view.HTMLElement) || decoration(node)) return;
    const update = (item: Element) => {
      if (!(item instanceof view.HTMLElement) || decoration(item)) return;
      if (add) observer.observe(item);
      else {
        observer.unobserve(item);
        visible.delete(item);
        forget(item);
      }
    };
    update(node);
    node.querySelectorAll("*").forEach(update);
  };
  if (content instanceof view.ShadowRoot) {
    for (const child of content.children) watch(child,true);
  } else watch(content,true);
  const change = new view.MutationObserver(records => {
    let changed = false;
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof view.HTMLElement || target instanceof view.ShadowRoot)) continue;
      if (target instanceof view.HTMLElement && decoration(target) && record.type === "attributes") continue;
      // A canvas bitmap can become origin-clean again only after a reset.
      if (target instanceof view.HTMLCanvasElement && (record.attributeName === "width" ||
          record.attributeName === "height")) unreadable.delete(target);
      for (const node of record.removedNodes) watch(node,false);
      for (const node of record.addedNodes) watch(node,true);
      if (record.type === "attributes" && target instanceof view.HTMLElement && visible.has(target)) classify(target);
      changed = true;
    }
    if (changed) notify();
  });
  change.observe(content,{childList:true,subtree:true,attributes:true,
    attributeFilter:["style","class","hidden","src","srcset","open","width","height","data-ui-joined"]});
  const reclassify = () => { visible.forEach(classify); notify(); };
  const scroll = content instanceof view.ShadowRoot ? content : doc;
  view.addEventListener("resize",reclassify);
  content.addEventListener("animationstart",started,true);
  content.addEventListener("transitionstart",started,true);
  content.addEventListener("load",notify,true);
  for (const type of videoEvents) content.addEventListener(type,videoChanged,true);
  scroll.addEventListener("scroll",notify,{capture:true,passive:true});
  const registry = {
    sources, unreadable, tiles,
    moving(host:HTMLElement) {
      let active = false;
      for (const [animation,target] of moving) {
        if (animation.playState !== "running" || !content.contains(target)) {
          moving.delete(animation);
          continue;
        }
        if (target.contains(host)) active = true;
        else for (const image of sources) {
          if (target.contains(image) && !host.contains(image)) { active = true; break; }
        }
      }
      return active;
    },
    subscribe(listener:()=>void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        observer.disconnect();
        resized.disconnect();
        change.disconnect();
        moving.clear();
        view.removeEventListener("resize",reclassify);
        content.removeEventListener("animationstart",started,true);
        content.removeEventListener("transitionstart",started,true);
        content.removeEventListener("load",notify,true);
        for (const type of videoEvents) content.removeEventListener(type,videoChanged,true);
        scroll.removeEventListener("scroll",notify,true);
        collections.delete(content);
      };
    },
  };
  collections.set(content,registry);
  return registry;
}

function behind(host: HTMLElement, node: HTMLElement, box: DOMRect, rect: DOMRect) {
  if (host.contains(node) || controls.has(node) || decoration(node)) return false;
  if (node.contains(host)) return true;
  if (node.closest(":modal") !== host.closest(":modal")) return false;
  const x = (Math.max(rect.left,box.left) + Math.min(rect.right,box.right)) / 2;
  const y = (Math.max(rect.top,box.top) + Math.min(rect.bottom,box.bottom)) / 2;
  const root = host.getRootNode();
  const stack = root instanceof host.ownerDocument.defaultView!.ShadowRoot && root.elementsFromPoint
    ? root.elementsFromPoint(x,y) : host.ownerDocument.elementsFromPoint(x,y);
  const source = stack.indexOf(node), control = stack.indexOf(host);
  if (control < 0 && source < 0 && root !== host.ownerDocument)
    return !!(node.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (source < 0) return node.ownerDocument.defaultView!.getComputedStyle(node).pointerEvents === "none";
  return control < 0 || source > control;
}

function position(css: string | undefined, free: number) {
  if (!css || css === "center") return free / 2;
  if (css === "left" || css === "top") return 0;
  if (css === "right" || css === "bottom") return free;
  return (parseFloat(css) || 0) * (css.endsWith("%") ? free / 100 : 1);
}

function sprite(context: CanvasRenderingContext2D, image: HTMLImageElement, style: CSSStyleDeclaration,
  width: number, height: number) {
  const iw = image.naturalWidth, ih = image.naturalHeight;
  const fit = style.backgroundSize;
  const [px, py] = style.backgroundPosition.split(" ");
  let w: number, h: number;
  if (fit === "cover" || fit === "contain") {
    const scale = (fit === "cover" ? Math.max : Math.min)(width / iw, height / ih);
    w = iw * scale;
    h = ih * scale;
  } else {
    const [sx, sy] = fit.split(" ");
    w = sx && sx !== "auto" ? position(sx, width) : iw;
    h = sy && sy !== "auto" ? position(sy, height) : ih * w / iw;
  }
  context.drawImage(image,position(px,width-w),position(py,height-h),w,h);
}

// Build a small texture even on browsers without CanvasRenderingContext2D.filter.
// The readback stays isolated from the scene in case this source is tainted.
function tile(canvas: HTMLCanvasElement, width: number, height: number,
  draw: (context: CanvasRenderingContext2D) => boolean, clear = false) {
  const scale = Math.min(clear ? 1/2 : 1/3.5,4094/Math.max(width,height),Math.sqrt(512_000/(width*height)));
  const tw = Math.max(1,Math.ceil(width*scale)), th = Math.max(1,Math.ceil(height*scale));
  // A one-texel gutter softens the seam where artwork meets the page.
  if (canvas.width !== tw+2) canvas.width = tw+2;
  if (canvas.height !== th+2) canvas.height = th+2;
  const context = canvas.getContext("2d", {willReadFrequently:true});
  if (!context) return;
  context.clearRect(0,0,canvas.width,canvas.height);
  context.save();
  try {
    context.beginPath();
    context.rect(1,1,tw,th);
    context.clip();
    context.setTransform(tw/width,0,0,th/height,1,1);
    context.imageSmoothingQuality = "high";
    if (!draw(context)) return;
  } finally { context.restore(); }
  // Half-resolution interpolation is enough diffusion for clear media.
  // Verify a clean origin before this tile reaches the shared scene.
  if (clear) {
    context.getImageData(0,0,1,1);
    return canvas;
  }
  // Blur the cached tile before bending it. Blurring after displacement
  // would erase the reflected detail on the two narrow shoulders.
  const pixels = context.getImageData(0,0,canvas.width,canvas.height);
  const data = pixels.data;
  const scratch = new Uint8ClampedArray(data.length);
  const stride = canvas.width*4;
  // Premultiply at transparent edges to avoid a black outline.
  for (let i=0; i<data.length; i+=4) {
    const a = data[i+3]! / 255;
    if (a === 1) continue;
    for (let k=i; k<i+3; k++) data[k] = data[k]! * a;
  }
  for (let i=0;i<data.length;i++) {
    scratch[i] = ((data[i-4] ?? 0) + 2*data[i]! + (data[i+4] ?? 0))/4;
  }
  for (let i=0;i<data.length;i+=4) {
    for (let k=i;k<i+4;k++) data[k] = ((scratch[k-stride] ?? 0) + 2*scratch[k]! + (scratch[k+stride] ?? 0))/4;
    const a = data[i+3]!;
    if (a && a !== 255) for (let k=i;k<i+3;k++) data[k] = data[k]! * 255/a;
  }
  context.putImageData(pixels,0,0);
  return canvas;
}

// Read only the part of a live frame that lies under the lens, plus room
// for the blur kernel. In particular, never copy a whole 4K video per tick.
function liveTile(buffer: HTMLCanvasElement, node: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
  style: CSSStyleDeclaration, rect: DOMRect, box: DOMRect, clear: boolean) {
  const iw = "videoWidth" in node ? node.videoWidth : "naturalWidth" in node ? node.naturalWidth : node.width;
  const ih = "videoHeight" in node ? node.videoHeight : "naturalHeight" in node ? node.naturalHeight : node.height;
  if (!iw || !ih) return;
  const {x,y,w,h} = fittedObject(style,rect,iw,ih);
  if (x >= box.right || x+w <= box.left || y >= box.bottom || y+h <= box.top) return;
  const left = Math.max(x,rect.left,box.left-8), top = Math.max(y,rect.top,box.top-8);
  const width = Math.min(x+w,rect.right,box.right+8)-left;
  const height = Math.min(y+h,rect.bottom,box.bottom+8)-top;
  if (width <= 0 || height <= 0) return;
  const texture = tile(buffer,width,height,ctx => {
    ctx.drawImage(node,(left-x)*iw/w,(top-y)*ih/h,width*iw/w,height*ih/h,0,0,width,height);
    return true;
  },clear);
  if (texture) return {texture,left,top,width,height};
}

// Pack source addresses instead of evaluating the lens for each scroll frame.
function remap(host:HTMLElement, width: number, height: number, radius: number, cornerStyle: RoundedCornerStyle | undefined, control: boolean) {
  const custom = unionOffsets(host,width,height);
  const field = custom ? undefined : glassField(width, height, radius, 1, cornerStyle ? {cornerStyle} : {},control);
  const offsets = custom ?? field!.offsets;
  const indices = new Uint32Array(width * height);
  for (let i = 0; i < indices.length; i++) {
    const dx = Math.round(offsets[2*i]!), dy = Math.round(offsets[2*i+1]!);
    if (custom) {
      const x = Math.min(width-1,Math.max(0,i%width+dx));
      const y = Math.min(height-1,Math.max(0,Math.floor(i/width)+dy));
      indices[i] = x + y * width;
    } else indices[i] = i + dx + width * dy;
  }
  const reflections = field?.reflections;
  // Live frames use one texel per CSS pixel even on Retina displays.
  // Smooth the glint along the top and bottom lips as they turn into the
  // shoulders, without widening the one-point highlight vertically.
  if (reflections) {
    for (let y=0; y<height; y++) {
      let previous = reflections[y*width]!;
      for (let i=y*width+1; i<(y+1)*width-1; i++) {
        const center = reflections[i]!;
        reflections[i] = .25 * (previous + 2*center + reflections[i+1]!);
        previous = center;
      }
    }
  }
  return { indices, reflections };
}

/** Add an optically displaced, readable artwork layer to a positioned,
 * isolated glass control. Uncovered areas retain the native CSS material. */
export function attachArtworkBackdrop(host: HTMLElement, {
  content: scope, artwork, material = "regular", tint = material === "clear" ? .16 : .36, radius, cornerStyle,
}: ArtworkBackdropOptions = {}, paint = host) {
  const doc = host.ownerDocument, view = doc.defaultView;
  const root = host.getRootNode();
  const content = scope ?? host.closest("dialog") ?? ("host" in root ? root as ShadowRoot : doc.body);
  if (!view || content.ownerDocument !== doc) throw new Error("Artwork requires a shared window");
  if (!(tint >= 0 && tint <= 1) || (radius !== undefined && (!Number.isFinite(radius) || radius < 0))) {
    throw new RangeError("Invalid artwork tint or radius");
  }
  const reduced = view.matchMedia("(prefers-reduced-transparency: reduce),(prefers-contrast: more),(forced-colors: active)");
  const canvas = doc.createElement("canvas");
  canvas.dataset.view = "ArtworkBackdrop";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = `position:absolute;inset:0;z-index:-1;width:100%;height:100%;pointer-events:none;
    filter:blur(var(--glass-artwork-blur,.55px)) saturate(115%) contrast(var(--glass-contrast,1)) brightness(var(--glass-brightness,${1-tint}))`;
  const scene = doc.createElement("canvas");
  const ctx = scene.getContext("2d", {willReadFrequently:true});
  const output = canvas.getContext("2d");
  const images = new Map<string, HTMLImageElement>();
  const contrast = paint === host ? undefined : createGlassContrast(host,paint);
  let lens: {image:HTMLImageElement; options:GlassEffectOptions; renderer:GlassEffectBinding} | undefined;
  const softFilter = canvas.style.filter;
  const releaseLens = () => {
    if (!lens) return;
    lens.renderer.dispose();
    lens = undefined;
    canvas.style.filter = softFilter;
  };
  const hide = () => {
    releaseLens();
    if (!canvas.hidden) {
      output?.clearRect(0,0,canvas.width,canvas.height);
      canvas.hidden = true;
    }
    contrast?.fallback();
  };
  const still = (node: HTMLElement, style: CSSStyleDeclaration, rect: DOMRect) => {
    const img = node instanceof view.HTMLImageElement;
    const css = style.backgroundImage;
    const src = img ? node.currentSrc || node.src : background.exec(css)?.[1];
    const gradient = !img && !src && css.includes("-gradient(");
    const {width,height} = rect;
    const key = gradient ? [css,style.width,style.height,style.backgroundSize,style.backgroundAttachment,style.backgroundBlendMode].join("|")
      : [src,Math.ceil(width/24),Math.ceil(height/24),style.backgroundPosition,style.backgroundSize,
        style.objectFit,style.objectPosition].join("|");
    const cached = registry.tiles.get(node);
    if (cached?.key === key) return cached.texture;
    let texture: HTMLCanvasElement | undefined;
    if (gradient) {
      // Element-sized CSS gradients. Custom background tiling, attachments
      // and blending are left to the browser's normal backdrop compositor.
      if (!style.backgroundSize.split(",").every(size => /^(?:(?:auto|100%)(?: (?:auto|100%))?|cover|contain)$/.test(size.trim())) ||
        style.backgroundAttachment.includes("fixed") || !style.backgroundBlendMode.split(",").every(v=>v.trim()==="normal")) return;
      const w = parseFloat(style.width) || width, h = parseFloat(style.height) || height;
      texture = tile(doc.createElement("canvas"),w,h,ctx => paintGradient(ctx,css,w,h));
    } else {
      if (!src || !(src.startsWith(view.location.origin + "/") || src.startsWith("data:image/") ||
          src.startsWith("blob:" + view.location.origin + "/"))) return;
      let image = img ? node : images.get(src);
      if (!image) {
        image = new view.Image();
        image.addEventListener("load",schedule,{once:true});
        images.set(src,image);
        image.src = src;
      }
      if (!image.complete || !image.naturalWidth) return;
      texture = tile(doc.createElement("canvas"),width,height,ctx => {
        if (img) {
          const {x,y,w,h} = fittedObject(style,rect,image.naturalWidth,image.naturalHeight);
          ctx.drawImage(image,x-rect.left,y-rect.top,w,h);
        } else sprite(ctx,image,style,width,height);
        return true;
      });
    }
    registry.tiles.set(node,{key,texture});
    return texture;
  };
  let buffer: HTMLCanvasElement | undefined;
  const videos = new Map<HTMLVideoElement,number>();
  const cancelVideos = () => {
    for (const [video,frame] of videos) video.cancelVideoFrameCallback(frame);
    videos.clear();
  };
  let mappedContour:object | undefined;
  let map: ReturnType<typeof remap>, frame: number | undefined, pixels: ImageData, mapRadius: number;
  let scatter: ReturnType<typeof glassScatter> | undefined;
  let localWidth = host.offsetWidth;
  const registry = collections.get(content) ?? discover(content);
  const outside = !content.contains(host);
  let disposed = false, settled = true, pending = "", timer: number | undefined;
  controls.add(host);
  canvas.hidden = true;
  paint.prepend(canvas);
  // Direct backdrop bindings have no encompassing GlassSurface.
  const contour = paint === host ? attachGlassContour(canvas, radius, cornerStyle, false) : undefined;
  const render = () => {
    frame = undefined;
    if (disposed) return;
    if (!ctx || !output) return hide();
    cancelVideos();
    if (canvas.parentNode !== paint) paint.prepend(canvas);
    const box = host.getBoundingClientRect();
    const w = Math.round(box.width), h = Math.round(box.height);
    if (reduced.matches || !w || !h || w*h > 512_000) return hide();
    if (registry.moving(host) || (outside && host.getAnimations?.().some(a => a.playState === "running"))) schedule();
    if (box.right <= 0 || box.bottom <= 0 || box.left >= view.innerWidth || box.top >= view.innerHeight) return hide();
    const paintStyle = view.getComputedStyle(paint);
    if (paintStyle.visibility !== "visible" || paintStyle.display === "none") return hide();
    const candidates = artwork ? content.querySelectorAll<HTMLElement>(artwork) : registry.sources;
    const layers: {node:HTMLElement, rect:DOMRect, style:CSSStyleDeclaration}[] = [];
    // A selected video can be fully transparent between previews. Keep the
    // same mapping, diffusion and tint across both ends of its crossfade.
    let media = false;
    for (const node of candidates) {
      if (!(node instanceof view.HTMLElement) || registry.unreadable.has(node)) continue;
      if (artwork && node instanceof view.HTMLVideoElement) media = true;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || rect.right <= box.left || rect.left >= box.right ||
          rect.bottom <= box.top || rect.top >= box.bottom || !behind(host,node,box,rect)) continue;
      if (node instanceof view.HTMLVideoElement) media = true;
      const style = view.getComputedStyle(node);
      if (style.visibility !== "visible" || style.opacity === "0" || style.filter.includes("blur(")) continue;
      layers.push({node,rect,style});
    }
    if (!layers.length) return hide();
    const scaledRadius = radius === undefined ? undefined : radius * box.width / (localWidth || box.width);
    // Use a full-resolution clear lens over a single photo. Sprites,
    // overlapping images and gaps use the composited scene below.
    const shape = unionContour(host);
    // A fixed foreground on a media control lets us use the same calibrated
    // transmission and specular response as the single-photo renderer.
    // Keep auto-ink bars on their per-item contrast path.
    const scheme = material === "clear" && !shape && paintStyle.getPropertyValue("--glass-ink")
      ? contrast?.lens().colorScheme : undefined;
    const control = !!scheme && (media || layers.some(({node}) => node instanceof view.HTMLCanvasElement));
    canvas.toggleAttribute("data-ui-reflections",control);
    if (material === "clear" && !shape && !media) {
      const {node,rect} = layers[0]!;
      if (layers.length === 1 && node instanceof view.HTMLImageElement && node.complete && node.naturalWidth &&
          rect.left <= box.left && rect.right >= box.right && rect.top <= box.top && rect.bottom >= box.bottom) {
        const ink: Pick<GlassEffectOptions,"colorScheme"|"onInkChange"> =
          contrast ? contrast.lens() : {colorScheme:"dark"};
        if (lens?.image !== node || lens.options.colorScheme !== ink.colorScheme) {
          releaseLens();
          canvas.style.filter = "none";
          const options: GlassEffectOptions = {
            sources:[node], renderer:"webgl2", backdropBrightness:1-tint, ...ink,
            ...(cornerStyle === undefined ? {} : {cornerStyle}),
          };
          lens = { image:node, options, renderer:createGlassRenderer(canvas,options) };
        }
        if (scaledRadius !== undefined) lens.options.radius = scaledRadius;
        canvas.hidden = false;
        if (lens.renderer.render()) return;
      }
    }
    releaseLens();
    // Stretch the current map through animated layout changes. Rebuild
    // once at rest so every intermediate frame remains inexpensive.
    const size = w+"x"+h;
    if (map && size !== pending) {
      settled = false;
      view.clearTimeout(timer);
      timer = view.setTimeout(() => { settled = true; schedule(); },80);
    }
    pending = size;
    const width = settled ? w : scene.width, height = settled ? h : scene.height;
    const sx = width/box.width, sy = height/box.height;
    const resized = !map || width !== canvas.width || height !== canvas.height || width !== scene.width || height !== scene.height;
    if (resized) {
      canvas.width = scene.width = width;
      canvas.height = scene.height = height;
      pixels = output.createImageData(width,height);
    }
    const nextRadius = Math.min(scaledRadius ?? Infinity, Math.min(width,height)/2);
    if (resized || mappedContour !== shape || control !== !!map.reflections || (settled && mapRadius !== nextRadius)) {
      mappedContour = shape;
      mapRadius = nextRadius;
      map = remap(host,width,height,mapRadius,cornerStyle,control);
      scatter = map.reflections ? glassScatter(width,height,1,true) : undefined;
    }
    // The calibrated finish already applies tint. Filtering again would
    // dim and blur away the narrow reflection on the outermost pixels.
    const filter = scatter ? "none" : softFilter;
    if (canvas.style.filter !== filter) canvas.style.filter = filter;
    ctx.clearRect(0,0,width,height);
    let visible = false;
    // Discovery order changes as elements scroll in and out of the viewport.
    // Paint ancestor backgrounds before their descendants.
    layers.sort((a,b) => a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    for (const {node,rect,style} of layers) {
      let texture: HTMLCanvasElement | undefined;
      let {left,top,width,height} = rect;
      try {
        // Poster frames and video use identical, lens-sized crops. Leave the
        // shared full-image cache for the softer regular material.
        const clear = material === "clear";
        if (node instanceof view.HTMLVideoElement || node instanceof view.HTMLCanvasElement ||
            (clear && media && node instanceof view.HTMLImageElement)) {
          if (node instanceof view.HTMLVideoElement && node.readyState < node.HAVE_CURRENT_DATA) continue;
          if (node instanceof view.HTMLImageElement && !node.complete) continue;
          buffer ??= doc.createElement("canvas");
          const live = liveTile(buffer,node,style,rect,box,clear);
          if (!live) continue;
          ({texture,left,top,width,height} = live);
          // Canvas drawing has no change event. Poll only while visible
          // and readable. Video can wake the lens on decoded frames.
          if (node instanceof view.HTMLCanvasElement) schedule();
          else if (node instanceof view.HTMLVideoElement && !node.paused && !node.ended) {
            if (node.requestVideoFrameCallback) videos.set(node,node.requestVideoFrameCallback(schedule));
            else schedule();
          }
        } else texture = still(node,style,rect);
      } catch (error) {
        // Firefox can keep a canvas tainted even after a resize. Discard
        // the isolated tile so the next readable layer gets a clean one.
        if (error instanceof view.DOMException && error.name === "SecurityError") {
          buffer = undefined;
          if (node instanceof view.HTMLVideoElement || node instanceof view.HTMLCanvasElement)
            registry.unreadable.add(node);
        }
        continue;
      }
      if (!texture) continue;
      const dx = width/(texture.width-2), dy = height/(texture.height-2);
      ctx.globalAlpha = Number(style.opacity);
      ctx.drawImage(texture,(left-box.left-dx)*sx,(top-box.top-dy)*sy,(width+2*dx)*sx,(height+2*dy)*sy);
      visible = true;
    }
    if (!visible) return hide();
    canvas.hidden = false;
    try {
      const source = new Uint32Array(ctx.getImageData(0,0,width,height).data.buffer);
      const target = new Uint32Array(pixels.data.buffer);
      const {indices,reflections} = map;
      for (let i = 0; i < target.length; i++) target[i] = source[indices[i]!]!;
      if (scatter && reflections) {
        // Refract first, soften the transmitted image, then reflect its
        // local colors along the rim. Geometry and blur buffers are reused.
        scatter(pixels.data);
        finishClearGlass(pixels.data,reflections,scheme === "dark" ? "white" : "black",1-tint);
      }
      output.putImageData(pixels,0,0);
      if (!scatter) contrast?.sample(pixels,1-tint);
    } catch {
      // A redirect to another origin must not break the rest of the control.
      scene.width = width;
      hide();
    }
  };
  function schedule() {
    if (!disposed && frame === undefined) frame = view!.requestAnimationFrame(render);
  }
  const resize = new view.ResizeObserver(entries => {
    for (const entry of entries) {
      if (entry.target !== host) continue;
      const size = entry.borderBoxSize?.[0];
      localWidth = !size ? host.offsetWidth :
        view.getComputedStyle(host).writingMode.startsWith("horizontal") ? size.inlineSize : size.blockSize;
    }
    schedule();
  });
  resize.observe(host,{box:"border-box"});
  const container = content instanceof view.ShadowRoot ? content.host : content;
  if (container !== host) resize.observe(container);
  // A scoped scrolling source need not contain its floating control.
  const control = outside ? new view.MutationObserver(schedule) : undefined;
  if (control) {
    control.observe(host,{attributeFilter:["style","class","hidden"]});
    host.addEventListener("animationstart",schedule);
    host.addEventListener("transitionstart",schedule);
  }
  const unsubscribe = registry.subscribe(schedule);
  reduced.addEventListener("change",schedule);
  render();
  return {
    refresh(next?: number) {
      if (disposed) return;
      if (next !== undefined) {
        if (!Number.isFinite(next) || next < 0) throw new RangeError("Invalid artwork radius");
        if (next === radius) return;
        radius = next;
        contour?.refresh(next);
        return schedule();
      }
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelVideos();
      releaseLens();
      contrast?.dispose();
      mappedContour = undefined;
      if (frame !== undefined) view.cancelAnimationFrame(frame);
      view.clearTimeout(timer);
      resize.disconnect();
      if (control) {
        control.disconnect();
        host.removeEventListener("animationstart",schedule);
        host.removeEventListener("transitionstart",schedule);
      }
      contour?.dispose();
      unsubscribe();
      controls.delete(host);
      reduced.removeEventListener("change",schedule);
      for (const image of images.values()) image.removeEventListener("load",schedule);
      images.clear();
      canvas.remove();
    },
  };
}
