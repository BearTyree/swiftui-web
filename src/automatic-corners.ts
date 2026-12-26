import { unevenRoundedRectangle, type RoundedCornerStyle } from "./geometry.js";
import { cssRadius, exteriorGap, hasCornerLayer, registerAutomaticCornerRefresh } from "./matched-corners.js";

export interface AutomaticCornerOptions {
  readonly cornerStyle?: RoundedCornerStyle | undefined;
  readonly cornerRadius?: number | undefined;
}

type Scope = Document | ShadowRoot;
/** Physical order, clockwise. Capture every corner during the batched CSS
 * read. Passing a live CSSStyleDeclaration to a paint callback can reflow. */
export function readCornerRadii(style:CSSStyleDeclaration) {
  return [style.borderTopLeftRadius,style.borderTopRightRadius,
    style.borderBottomRightRadius,style.borderBottomLeftRadius] as const;
}
type RadiusListener = (radii: ReturnType<typeof readCornerRadii>, width:number, height:number) => void;
interface Entry {
  element: HTMLElement;
  options: AutomaticCornerOptions | undefined;
  radiusListener?: RadiusListener | undefined;
  transitions?: Set<string>;
  width: number;
  height: number;
  key: string;
  previous: string;
  priority: string;
}

const property = "--ui-auto-clip";
const sheetText = `
:where(button[data-ui-button]:not([data-glass])) { border-radius:var(--ui-button-radius,12px) }
:where([data-ui-rounded]:not([data-glass])) { clip-path:var(--ui-auto-clip) }
/* Non-replaced inline boxes have no single border box for a path. */
:where([data-ui-inline]) { display:inline-block }
/* 50% normally paints an ellipse even if a capsule path is supplied. */
[data-ui-capsule]:not([data-glass]) { border-radius:99999px!important }
`;

function clear(entry:Entry) {
  const { element } = entry;
  if (entry.key) {
    element.style.setProperty(property,entry.previous,entry.priority);
    element.removeAttribute("data-ui-rounded");
    entry.key = "";
  }
  element.removeAttribute("data-ui-capsule");
  element.removeAttribute("data-ui-inline");
}

// Read all live computed values before writing any masks. Mixing those
// operations forces the browser to recalculate styles once per control.
function measure(entry:Entry, style:CSSStyleDeclaration) {
  const {element, options} = entry;
  let {width,height} = entry;
  if (!options || element.hasAttribute("data-glass") || hasCornerLayer(element) ||
      element.dataset.uiCornerStyle === "circular" || options.cornerStyle === "circular") return;
  const css = readCornerRadii(style);
  const inline = style.display === "inline";
  if (inline && (!width || !height) && css.some(value=>parseFloat(value)>0)) {
    width = element.offsetWidth;
    height = element.offsetHeight;
  }
  if (!width || !height) return;
  const short = Math.min(width,height);
  const [tl,tr,br,bl] = css.map(v => options.cornerRadius ?? cssRadius(v,short)) as [number,number,number,number];
  if (!(tl || tr || bl || br)) return;
  const full = Math.min(tl,tr,bl,br) >= short / 2;
  const explicit = (options.cornerStyle ?? element.dataset.uiCornerStyle) === "continuous";
  if (full && width === height && !explicit) return;
  // Use native radius for the fallback and the shadow, never let an
  // elliptical background truncate the ends of the continuous silhouette.
  const capsule = full && width !== height && css.some(v=>v.includes("%"));
  const gap = exteriorGap(element,style);
  const key = [width,height,tl,tr,br,bl,gap].join("/");
  return {key,width,height,tl,tr,br,bl,capsule,inline,gap};
}

type Measurement = NonNullable<ReturnType<typeof measure>>;
// Identically sized items in a list reuse the same path data.
const cache = new Map<string,string>();
function contour({key,width,height,tl,tr,br,bl,gap}:Measurement) {
  const cached = cache.get(key);
  if (cached) return cached;
  const cornerRadii = {topLeading:tl, topTrailing:tr, bottomTrailing:br, bottomLeading:bl};
  const shape = unevenRoundedRectangle({width,height,cornerRadii});
  let clip = shape.clipPath;
  if (gap !== undefined) {
    // Leave the area outside the control available for its own focus
    // indicator and shadow. Cut away only the strip between the browser's
    // circular paint boundary and the continuous outline.
    const margin = 256;
    const outside = `M-${margin} -${margin}H${width+margin}V${height+margin}H-${margin}Z`;
    const boundary = unevenRoundedRectangle({width,height,cornerRadii,style:"circular",inset:-gap});
    clip = `path(evenodd, "${outside}${boundary.svgPath}${shape.svgPath}")`;
  }
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  cache.set(key,clip);
  return clip;
}

function paint(entry:Entry, size:Measurement | undefined) {
  if (!size) return clear(entry);
  const { element } = entry;
  element.toggleAttribute("data-ui-capsule",size.capsule);
  if (size.inline) element.toggleAttribute("data-ui-inline",true);
  if (entry.key === size.key && element.style.getPropertyValue(property)) return;
  entry.key = size.key;
  element.style.setProperty(property,contour(size));
  element.setAttribute("data-ui-rounded","");
}

// Share observers, event delegation and a single style sheet across all
// bindings in a document (or a shadow tree), including framework adapters.
const managers = new WeakMap<Scope,ReturnType<typeof manager>>();
function manager(root:Scope) {
  const doc = "head" in root ? root : root.ownerDocument;
  const view = doc.defaultView!;
  const sheet = doc.createElement("style");
  sheet.textContent = sheetText;
  ("head" in root ? root.head : root).prepend(sheet);
  const entries = new Map<HTMLElement,Entry>();
  const pending = new Set<Entry>();
  const animated = new Set<Entry>();
  let frame = 0;
  function render(batch:Entry[], sizes?:Map<Entry,ResizeObserverSize>) {
    for (const {element,options} of batch) if (options) element.removeAttribute("data-ui-capsule");
    const measurements = batch.map(entry => {
      const {element} = entry;
      const css = view.getComputedStyle(element);
      const size = sizes?.get(entry);
      if (size) {
        const vertical = /^(vertical|sideways)/.test(css.writingMode);
        entry.width = vertical ? size.blockSize : size.inlineSize;
        entry.height = vertical ? size.inlineSize : size.blockSize;
      } else if (entry.options && (sizes || !resize || !entry.width || !entry.height)) {
        entry.width = element.offsetWidth;
        entry.height = element.offsetHeight;
      }
      return { shape:measure(entry,css), radius:entry.radiusListener && readCornerRadii(css) };
    });
    batch.forEach((entry,i) => {
      const {shape,radius} = measurements[i]!;
      if (entry.options) paint(entry,shape);
      if (radius !== undefined) entry.radiusListener?.(radius, entry.width, entry.height);
    });
  }
  function flush() {
    frame = 0;
    const batch = [...pending];
    pending.clear();
    render(batch);
    for (const entry of animated) queue(entry);
  }
  function queue(entry:Entry) {
    pending.add(entry);
    if (!frame) frame = view.requestAnimationFrame(flush);
  }
  const resize = view.ResizeObserver && new view.ResizeObserver(changes => {
    const batch:Entry[] = [];
    const sizes = new Map<Entry,ResizeObserverSize>();
    for (const item of changes) {
      const entry = entries.get(item.target as HTMLElement);
      if (!entry) continue;
      batch.push(entry);
      if (item.borderBoxSize?.[0]) sizes.set(entry,item.borderBoxSize[0]);
    }
    render(batch,sizes);
  });
  function descendants(parent:HTMLElement) {
    if (!parent.childElementCount) return;
    for (const child of parent.querySelectorAll<HTMLElement>("*")) {
      const entry = entries.get(child);
      if (entry) queue(entry);
    }
  }
  function stateChanged(event:Event) {
    // A parent selector can style a child when a pointer enters the
    // parent. Stop at the common ancestor so sibling moves stay local.
    const crossing = /^(pointerover|pointerout|focusin|focusout)$/.test(event.type);
    const related = (event as FocusEvent).relatedTarget;
    let branch:HTMLElement | undefined;
    for (const node of event.composedPath()) {
      if (!(node instanceof view.HTMLElement)) continue;
      if (crossing && related instanceof view.Node && node.contains(related)) break;
      if (crossing || !branch) branch = node;
      const entry = entries.get(node);
      if (!entry) continue;
      if (event.type.startsWith("transition")) {
        const property = (event as TransitionEvent).propertyName;
        if (!property.endsWith("radius") || event.target !== node) return;
        if (event.type === "transitionrun") {
          (entry.transitions ??= new Set()).add(property);
          animated.add(entry);
        } else {
          entry.transitions?.delete(property);
          if (!entry.transitions?.size) animated.delete(entry);
        }
      }
      queue(entry);
    }
    if (branch && !event.type.startsWith("transition")) descendants(branch);
  }
  const events = ["pointerover","pointerout","pointerdown","pointerup","pointercancel",
    "focusin","focusout","keydown","keyup","transitionrun","transitionend","transitioncancel"];
  for (const event of events) root.addEventListener(event,stateChanged,true);
  const refresh = () => { for (const entry of entries.values()) queue(entry); };
  view.addEventListener("resize",refresh);
  const mutations = new view.MutationObserver(records => {
    for (const {target,attributeName,oldValue} of records) {
      if (!(target instanceof view.HTMLElement) || !attributeName ||
          attributeName === "data-ui-rounded" || attributeName === "data-ui-capsule" ||
          attributeName === "data-ui-inline") continue;
      const entry = entries.get(target);
      let inherited = attributeName !== "style";
      if (!inherited) {
        if (target.dataset.view === "GlassSurface") continue;
        // Ignore transform feedback and our own clip updates. Custom
        // properties may set a radius on a previously square descendant.
        const relevant = /(?:^|;)\s*(?:border[^:;]*radius|box-shadow|outline[^:;]*|--(?!ui-auto-clip|ui-glass-ink|ui-lift-[xy]\s*:)[^:;]+)\s*:[^;]*/g;
        const before = oldValue?.match(relevant)?.join();
        const after = target.getAttribute("style")?.match(relevant)?.join();
        if (before === after && (!entry?.key || target.style.getPropertyValue(property))) continue;
        inherited = /--|radius/.test((before ?? "") + (after ?? ""));
      }
      if (entry) queue(entry);
      if (!inherited) continue;
      if ("host" in root && !root.contains(target)) refresh();
      else descendants(target);
    }
  });
  mutations.observe(root,{subtree:true,attributes:true,attributeOldValue:true});
  // A host or its ancestors can change CSS variables inherited across a
  // shadow boundary. Watch only those nodes, not the entire outer tree.
  if ("host" in root) {
    let ancestor:Element | null = root.host;
    while (ancestor) {
      mutations.observe(ancestor,{attributes:true,attributeOldValue:true});
      const tree = ancestor.getRootNode();
      ancestor = ancestor.parentElement ?? (tree instanceof view.ShadowRoot ? tree.host : null);
    }
  }
  function add(element:HTMLElement,options?:AutomaticCornerOptions,listener?:RadiusListener) {
    // A framework button can own both a normal contour and a temporary
    // glass surface. Neither binding should unregister the other.
    const entry:Entry = entries.get(element) ?? {element,options,width:0,height:0,key:"",
      previous:element.style.getPropertyValue(property),priority:element.style.getPropertyPriority(property)};
    if (listener) entry.radiusListener = listener;
    else entry.options = options;
    const existing = entries.has(element);
    entries.set(element,entry);
    registerAutomaticCornerRefresh(element,() => render([entry]));
    if (resize && !existing) resize.observe(element,{box:"border-box"});
    else queue(entry);
    return () => {
      if (listener) entry.radiusListener = undefined;
      else {
        entry.options = undefined;
        clear(entry);
      }
      if (entry.radiusListener || entry.options) return queue(entry);
      pending.delete(entry);
      animated.delete(entry);
      entries.delete(element);
      registerAutomaticCornerRefresh(element);
      resize?.unobserve(element);
    };
  }
  function dispose() {
    if (frame) view.cancelAnimationFrame(frame);
    resize?.disconnect();
    mutations.disconnect();
    for (const event of events) root.removeEventListener(event,stateChanged,true);
    view.removeEventListener("resize",refresh);
    sheet.remove();
    managers.delete(root);
  }
  return {add,dispose,users:0};
}

function acquire(node:HTMLElement) {
  const tree = node.getRootNode();
  const root = ("host" in tree ? tree : node.ownerDocument) as Scope;
  let shared = managers.get(root);
  if (!shared) managers.set(root,shared=manager(root));
  shared.users++;
  return shared;
}

/** Give one framework-owned element the same treatment as a mounted view. */
export function attachAutomaticCorners(element: HTMLElement, options: AutomaticCornerOptions = {}) {
  return subscribe(element,options);
}

/** Glass clips its paint layer instead of the host. Share the batched
 * style reads for CSS selectors, inherited variables and transitions. */
export function observeCornerRadius(element: HTMLElement, listener: RadiusListener) {
  return subscribe(element,undefined,listener);
}

function subscribe(element:HTMLElement, options?:AutomaticCornerOptions, listener?:RadiusListener) {
  const shared = acquire(element);
  const remove = shared.add(element,options,listener);
  let active = true;
  return { dispose() {
    if (!active) return;
    active = false;
    remove();
    if (!--shared.users) shared.dispose();
  }};
}
