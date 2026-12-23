import type { GlassInk } from "./material.js";

// CSS-filtered pixels bypass the calibrated clear lens finish. Choose the
// higher contrast ink using their displayed, linear-light luminance.
function linear(channel:number) {
  const value = Math.max(0, Math.min(255,channel)) / 255;
  return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
}
function luminance(r:number, g:number, b:number) {
  return .2126 * linear(r) + .7152 * linear(g) + .0722 * linear(b);
}

function rgb(color:string) {
  if (!color.startsWith("rgb")) return;
  const [r,g,b,a = 1] = color.match(/[\d.]+/g)!.map(Number);
  return {r:r!,g:g!,b:b!,a};
}

// Estimate a flat backdrop from the center of the control. Stop at the
// first opaque color, including the solid accessibility replacement.
function background(host:HTMLElement, paint:HTMLElement) {
  const doc = host.ownerDocument, view = doc.defaultView!;
  const result = rgb(view.getComputedStyle(paint).backgroundColor);
  if (!result || result.a === 1) return result;
  const {x,y,width,height} = host.getBoundingClientRect();
  if (!width || !height) return;
  const root = host.getRootNode();
  const scope = root instanceof view.ShadowRoot && typeof root.elementsFromPoint === "function" ? root : doc;
  const stack = scope.elementsFromPoint(x+width/2,y+height/2);
  const index = stack.indexOf(host);
  if (index < 0) return;
  // Hit testing skips decorative backdrops. Include the negative-z layers
  // of an isolated presentation before sampling the document behind it.
  const modal = host.closest("dialog");
  const boundary = modal ? stack.indexOf(modal) : -1;
  if (modal && boundary > index) {
    const layers = [];
    for (const child of modal.children) {
      if (child.contains(host) || stack.includes(child)) continue;
      const style = view.getComputedStyle(child);
      if (style.pointerEvents !== "none" || style.visibility !== "visible" ||
          !(Number(style.zIndex) < 0) || style.position === "static") continue;
      const r = child.getBoundingClientRect();
      if (x+width/2 >= r.left && x+width/2 < r.right && y+height/2 >= r.top && y+height/2 < r.bottom) {
        layers.push({ child, z:Number(style.zIndex) });
      }
    }
    layers.reverse().sort((a,b) => b.z-a.z);
    stack.splice(boundary,0,...layers.map(layer => layer.child));
  }
  // A page made entirely of positioned controls can have a zero-height
  // body whose background is still propagated onto the viewport.
  if (doc.body && !stack.includes(doc.body)) stack.push(doc.body);
  result.r *= result.a;
  result.g *= result.a;
  result.b *= result.a;
  for (let i = index; i < stack.length; i++) {
    const element = stack[i]!;
    const style = view.getComputedStyle(element);
    if (style.backgroundImage !== "none" || element.matches("img, video, canvas")) return;
    const color = rgb(style.backgroundColor);
    if (!color) return;
    const alpha = (1-result.a) * color.a * Number(style.opacity);
    result.r += color.r * alpha;
    result.g += color.g * alpha;
    result.b += color.b * alpha;
    result.a += alpha;
    if (result.a >= 1) return result;
  }
  const paper = view.getComputedStyle(doc.documentElement).colorScheme === "dark" ? 0 : 255;
  const fill = (1-result.a) * paper;
  return {r:result.r+fill,g:result.g+fill,b:result.b+fill};
}

function factor(style:CSSStyleDeclaration, name:string, fallback:number) {
  const value = style.getPropertyValue(name).trim();
  const n = parseFloat(value);
  return Number.isFinite(n) ? n / (value.endsWith("%") ? 100 : 1) : fallback;
}

export function createGlassContrast(host:HTMLElement, paint:HTMLElement) {
  const view = host.ownerDocument.defaultView!;
  const forced = view.matchMedia("(forced-colors: active)");
  const property = "--ui-glass-ink";
  const previous = host.style.getPropertyValue(property);
  const priority = host.style.getPropertyPriority(property);
  let current:GlassInk | null = null;
  function apply(ink:GlassInk | null) {
    if (current === ink) return;
    current = ink;
    host.style.setProperty(property, ink ?? previous, ink ? "" : priority);
  }
  function choose(level:number) {
    // Both colors meet 4.5:1 in this narrow interval. Keep the current
    // foreground there to avoid flicker while scrolling.
    const crossover = current === "black" ? .175 : current === "white" ? .183 : .179;
    apply(level > crossover ? "black" : "white");
  }
  function fallback() {
    const color = forced.matches ? undefined : background(host,paint);
    if (color) choose(luminance(color.r,color.g,color.b));
    else apply(null);
  }
  // A stylesheet can explicitly set the same white as our default. Check
  // whether the private fallback wins the cascade on the first clear photo
  // and on class changes. Inline colors and --glass-ink need no probe.
  let checkedClass:string | undefined, automatic = false;
  return {
    lens() {
      const style = view.getComputedStyle(host);
      if (!host.style.color && !style.getPropertyValue("--glass-ink")) {
        if (checkedClass !== host.className) {
          checkedClass = host.className;
          host.style.setProperty(property,"#010203");
          automatic = view.getComputedStyle(host).color === "rgb(1, 2, 3)";
          host.style.setProperty(property,current ?? previous,current ? "" : priority);
        }
        if (automatic) return {onInkChange:apply};
      }
      const color = rgb(style.color);
      const dark = !color || luminance(color.r,color.g,color.b) > .179;
      const colorScheme = dark ? "dark" : "light";
      return {colorScheme} as const;
    },
    sample({data,width,height}:ImageData, brightness:number) {
      const style = view.getComputedStyle(host);
      const gain = factor(style,"--glass-brightness",brightness);
      const contrast = factor(style,"--glass-contrast",1);
      const scale = contrast * gain;
      const bias = (1-contrast) * 127.5 * gain;
      let total = 0, count = 0;
      for (let y = 1; y < 4; y++) for (let x = 1; x < 8; x++) {
        const p = 4 * (Math.floor(height * y / 4) * width + Math.floor(width * x / 8));
        const weight = data[p+3]! / 255;
        if (!weight) continue;
        total += luminance(data[p]! * scale + bias,data[p+1]! * scale + bias,data[p+2]! * scale + bias) * weight;
        count += weight;
      }
      if (count) choose(total/count);
      else fallback();
    },
    fallback,
    dispose() { apply(null); },
  };
}
