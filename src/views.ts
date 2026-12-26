import { attachBar, attachScrollEdgeEffect, barCSS } from "./bars.js";
import { attachGlassEffectContainer } from "./glass-container.js";
import { typographyCSS, type FontName } from "./typography.js";
import { attachLazyVStack, type LazyVStackOptions } from "./lazy-stack.js";
import type { Transition } from "./transition.js";
import { stackAnimation, type StackAnimationProps } from "./adapter-animation.js";
import type { ScrollEffectOptions } from "./scroll-effect.js";
import { attachAutomaticCorners } from "./automatic-corners.js";
import type { Binding } from "./state.js";
import { Spring } from "./spring.js";
import { springKeyframes } from "./keyframes.js";
import { attachButtonStyle } from "./button.js";
import { bindArtworkEdge, bindFocusLift, bindGlassEdge, focusLiftCSS } from "./focus-lift.js";
import { sliderCSS } from "./slider-track.js";
import { stackCSS, stackStyle, type StackOptions } from "./stacks.js";
import { attachGlassSurface, type GlassSurfaceOptions } from "./backdrop.js";
import { bindTabAccessory, tabAccessoryCSS, type TabAccessoryOptions } from "./tab-accessory.js";
export type { TabAccessoryOptions } from "./tab-accessory.js";
import { attachContinuousShape, type ContinuousShapeOptions } from "./continuous-shape.js";

/** DOM views for applications without a framework. Children are inserted as
 * nodes or literal text. Attributes describe the host, never HTML fragments. */
export type ViewChild = Node | string | number | false | null | undefined;
type ViewProps<Extra = never> = Record<string, string | number | boolean | null | undefined | Extra> & {
  as?: keyof HTMLElementTagNameMap;
  cornerRadius?: number;
  cornerStyle?: "continuous" | "circular";
  font?: FontName;
  animationId?: string | number;
  transition?: Transition;
};
export type ViewAttributes = ViewProps;

function attributes(element: Element, props: ViewAttributes) {
  for (const [key, value] of Object.entries(props)) {
    if (key === "as" || key === "cornerRadius" || key === "cornerStyle" || value == null) continue;
    if (key === "font" || key === "animationId" || key === "transition") {
      const attribute = key === "font" ? "data-ui-font" : key === "animationId" ? "data-animation-id" : "data-transition";
      element.setAttribute(attribute,String(value));
      continue;
    }
    if (typeof value === "function" || /^on/i.test(key)) throw new TypeError("Use an event listener for " + key);
    const bool = typeof value === "boolean" && !key.startsWith("aria-");
    if (!bool || value) element.setAttribute(key, bool ? "" : String(value));
  }
}

const cornerRadii = new WeakMap<HTMLElement,number>();

function view<K extends keyof HTMLElementTagNameMap>(name: string, tag: K) {
  return function build<T extends keyof HTMLElementTagNameMap = K>(
    props: ViewAttributes & { as?: T } = {}, ...children: ViewChild[]
  ): HTMLElementTagNameMap[T] {
    const node = document.createElement(props.as ?? tag) as HTMLElementTagNameMap[T];
    attributes(node, props);
    node.dataset.view = name;
    if (props.cornerRadius != null) {
      if (!Number.isFinite(props.cornerRadius) || props.cornerRadius < 0) throw new RangeError("Invalid corner radius");
      node.style.borderRadius = props.cornerRadius + "px";
      cornerRadii.set(node, props.cornerRadius);
    }
    if (props.cornerStyle) node.dataset.uiCornerStyle = props.cornerStyle;
    for (const child of children) {
      if (child != null && child !== false) node.append(typeof child === "number" ? String(child) : child);
    }
    return node;
  };
}

export const Group = view("Group", "div");
const text = view("Text", "span");
export function Text(value: string | number | ViewAttributes, ...children: ViewChild[]) {
  return typeof value === "object" ? text(value, ...children) : text({}, value, ...children);
}
export const Label = view("Label", "label");
export const Image = view("Image", "img");
export const Canvas = view("Canvas", "canvas");
type AnimatedProps = ViewProps<StackAnimationProps["animation"]> & StackAnimationProps;

function animated<T extends HTMLElement>(node:T, options:StackAnimationProps["animation"]) {
  if (!options) return node;
  return modifier(node,host => {
    const binding = stackAnimation();
    binding.update(host, options);
    return binding;
  });
}

function stack(kind: "HStack" | "VStack" | "Grid") {
  const create = view(kind, "div");
  return ({alignment, spacing, columns, animation, ...attributes}: AnimatedProps & StackOptions = {}, ...children: ViewChild[]) => {
    const node = create(attributes as ViewAttributes,...children);
    const css = stackStyle(kind,{alignment,spacing,columns});
    if (spacing != null) node.style.gap = css.gap!;
    if (columns != null && css.gridTemplateColumns) node.style.gridTemplateColumns = css.gridTemplateColumns;
    if (alignment) {
      if (css.alignItems) node.style.alignItems = css.alignItems;
      if (css.justifyItems) node.style.justifyItems = css.justifyItems;
    }
    return animated(node,animation);
  };
}
export const HStack = stack("HStack");
export const VStack = stack("VStack");
export const Grid = stack("Grid");
export const ScrollView = view("ScrollView", "div");
/** Bounded scroll host. Only visible rows and overscan call renderRow. */
export function LazyVStack<T,K extends string | number>(options:LazyVStackOptions<T,K>, props:ViewAttributes = {}) {
  const stack = view("LazyVStack","div")(props);
  return modifier(stack,host => attachLazyVStack(host,options));
}

export const Section = view("Section", "section");
const list = view("List", "div");
export function List<T extends keyof HTMLElementTagNameMap = "div">(
  { animation, ...props }:AnimatedProps & {as?:T} = {}, ...children:ViewChild[]
) {
  return animated(list<T>(props as ViewAttributes & {as?:T},...children),animation);
}
const split = view("NavigationSplitView", "div");

/** A persistent sidebar and detail with an optional bottom toolbar and
 * trailing inspector. The toolbar and detail always share column bounds. */
export function NavigationSplitView(
  {sidebar, detail, toolbar, inspector}: {
    sidebar: HTMLElement; detail: HTMLElement; toolbar?: HTMLElement; inspector?: HTMLDialogElement;
  }
) {
  sidebar.dataset.column = "sidebar";
  detail.dataset.column = "detail";
  if (toolbar) toolbar.dataset.column = "toolbar";
  if (inspector) inspector.dataset.column = "inspector";
  return split({},sidebar,detail,toolbar,inspector);
}
type BarProps<T extends keyof HTMLElementTagNameMap> = ViewProps<GlassSurfaceOptions> & {
  as?:T;
  glass?:boolean | GlassSurfaceOptions;
};
function bar<K extends "div" | "nav">(kind:"Toolbar" | "TabBar", tag:K) {
  const create = view(kind,tag);
  return function <T extends keyof HTMLElementTagNameMap = K>(
    { glass = true, ...props }:BarProps<T> = {}, ...children:ViewChild[]
  ) {
    const node = create<T>(props as ViewAttributes & {as?:T}, ...children);
    const options:GlassSurfaceOptions = typeof glass === "object" ? {...glass} : {};
    if (props.cornerStyle) options.cornerStyle ??= props.cornerStyle;
    if (glass) modifier(node,host => explicitGlass.has(host) ? {dispose(){}} : attachBar(host,options));
    return node;
  };
}
export const Toolbar = bar("Toolbar","div");
export const TabBar = bar("TabBar","nav");

export function GlassEffectContainer(
  {spacing, ...props}:ViewAttributes & {spacing?:number} = {}, ...children:ViewChild[]
) {
  const host = view("GlassEffectContainer","div")(props,...children);
  return modifier(host,node => attachGlassEffectContainer(node,spacing === undefined ? {} : {spacing}));
}

export function scrollEdgeEffect<T extends HTMLElement>(node:T, options:ScrollEffectOptions = {}):T {
  // An edge uses a continuous fade against its scroller, not a floating capsule.
  explicitGlass.add(node);
  return modifier(node,host => {
    const scroller = host.parentElement?.closest<HTMLElement>('[data-view="ScrollView"],[data-view="LazyVStack"]');
    return attachScrollEdgeEffect(host,scroller ?? host.ownerDocument.documentElement,options);
  });
}

export function Tab(title:string, value:string, icon:Node, role?:"search") {
  return Button({"data-nav":value,"data-ui-search":role === "search","aria-label":title},
    icon,role === "search" ? null : Text(title));
}

/** Attach a persistent glass accessory above a tab bar. A search-role tab
 * gets its own circle. Keep the same controls mounted during minimization. */
export function tabViewBottomAccessory(bar:HTMLElement, accessory:HTMLElement, options:TabAccessoryOptions) {
  const tabs = Array.from(bar.children).filter((item):item is HTMLButtonElement =>
    item instanceof HTMLButtonElement && item.hasAttribute("data-nav"));
  const search = tabs.find(tab => tab.hasAttribute("data-ui-search"));
  const primary = tabs.filter(tab => tab !== search);
  if (!primary.length || primary.some(tab => tab.hasAttribute("data-ui-search"))) {
    throw new TypeError("A tab bar needs a primary tab and at most one search tab");
  }
  bar.style.setProperty("--ui-tab-count",String(primary.length));
  accessory.setAttribute("data-ui-accessory","");
  const surface = (node:HTMLElement) => explicitGlass.has(node) || node.dataset.view === "TabBar" ||
    node.dataset.view === "Toolbar" ? node : glassEffect(node);
  const host = Toolbar({as:"footer",glass:false,"data-ui-tab-layout":true},
    surface(accessory), surface(bar), search && surface(search));
  return modifier(host, () => bindTabAccessory(host,bar,primary,search,options));
}
export const FullScreenCover = view("FullScreenCover", "dialog");
export const Inspector = view("Inspector", "dialog");
const field = view("TextField", "input");
function bindInput<T>(input:HTMLInputElement, binding:Binding<T> | ((value:T) => void) | undefined,
  read:()=>T, write:(value:T)=>void) {
  if (!binding) return input;
  if (typeof binding === "function") {
    input.addEventListener("input", () => binding(read()));
    return input;
  }
  return modifier(input, () => {
    const sync = (next:T) => { if (!Object.is(next,read())) write(next); };
    sync(binding.wrappedValue);
    const off = binding.onChange(sync);
    const update = () => { binding.wrappedValue = read(); };
    input.addEventListener("input",update);
    return { dispose() { off(); input.removeEventListener("input",update); } };
  });
}

export function TextField(props: ViewAttributes = {}, value?: Binding<string> | ((value:string) => void)) {
  const input = field({...props,as:"input"});
  return bindInput(input,value,()=>input.value,next=>{ input.value = next; });
}
export const FileImporter = (props: ViewAttributes = {}) =>
  view("FileImporter","input")({...props,as:"input",type:"file",hidden:true});

const button = view("Button", "button");
const slider = view("Slider", "input");
type ButtonAction = (event: MouseEvent) => void;
type ButtonProps = {
  cornerRadius?: number;
  cornerStyle?: "continuous" | "circular";
  font?: FontName;
  animationId?: string | number;
  transition?: Transition;
  action?: ButtonAction;
  pressedScale?: number;
  [attribute: string]: ViewAttributes[string] | ButtonAction;
};

export function Button(title:string, action:ButtonAction): HTMLButtonElement;
export function Button(props?:ButtonProps, ...children:ViewChild[]): HTMLButtonElement;
export function Button(props:ButtonProps | string = {}, ...content:(ViewChild | ButtonAction)[]) {
  const shorthand = typeof props === "string";
  const { pressedScale = .96, action, ...attrs } = shorthand
    ? { action:content[0] as ButtonAction } : props;
  const children = shorthand ? [props] : content as ViewChild[];
  if (typeof pressedScale !== "number") throw new TypeError("Expected a numeric pressedScale");
  const control = button({type:"button", ...attrs as ViewAttributes, as:"button"}, ...children);
  if (action) control.addEventListener("click",action);
  if (pressedScale !== 1) attachButtonStyle(control, { pressedScale });
  return control;
}

/** Set the slider and filled track synchronously without firing user input. */
export function setSliderValue(control:HTMLInputElement, value:number, maximum?:number) {
  if (maximum !== undefined) control.max = String(maximum);
  control.valueAsNumber = value;
  const span = Number(control.max) - Number(control.min);
  const fraction = span > 0 ? (control.valueAsNumber - Number(control.min)) / span : 0;
  control.style.setProperty("--position", (fraction * 100) + "%");
  control.style.setProperty("--ui-slider-progress", String(fraction));
}

export function Slider(
  {thumbVisibility, ...props}: ViewAttributes & {thumbVisibility?: "always" | "onInteraction"} = {},
  value?: Binding<number> | ((value:number) => void),
) {
  const control = slider({min:0, max:1, step:"any", ...props, type:"range", as:"input"});
  if (thumbVisibility === "onInteraction") control.dataset.uiSliderThumb = thumbVisibility;
  const update = () => setSliderValue(control,control.valueAsNumber);
  control.addEventListener("input",update);
  update();
  return bindInput(control,value,()=>control.valueAsNumber,next=>setSliderValue(control,next));
}

export interface PickerOption {
  readonly label: string;
  readonly value: string;
  readonly disabled?: boolean;
}

const picker = view("Picker","div");
const radio = view("PickerInput","input");
/** Segmented choice. A shared form name lets the browser handle selection,
 * keyboard navigation, change events and resetting to the initial value. */
export function Picker(
  {name, value, disabled, required, form, ...props}:ViewAttributes & {
    name:string; value?:string; disabled?:boolean; required?:boolean; form?:string;
  }, options:readonly PickerOption[],
) {
  if (!name) throw new TypeError("A picker needs a radio group name");
  const segment:ViewAttributes = {};
  if (props.cornerStyle) segment.cornerStyle = props.cornerStyle;
  if (props.cornerRadius != null) segment.cornerRadius = Math.max(0, props.cornerRadius - 3);
  return picker({...props, as:"div", role:"radiogroup"}, ...options.map(option =>
    Label(segment, radio({
      name, form, required, type:"radio", value:option.value, checked:value === option.value,
      disabled:disabled || option.disabled,
    }), option.label)
  ));
}

/** A custom symbol is drawn from vector primitives on a shared point grid. */
export interface SymbolPart {
  readonly shape: "path" | "rect" | "circle";
  readonly attributes: ViewAttributes;
}
export function SymbolImage(parts: readonly SymbolPart[], size = 22, label?: string) {
  if (!Number.isFinite(size) || size <= 0) throw new RangeError("Expected a positive symbol size");
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  attributes(svg, {width:size, height:size, viewBox:"0 0 24 24", fill:"none", stroke:"currentColor",
    "stroke-width":1.9, "stroke-linecap":"round", "stroke-linejoin":"round",
    "data-view":"SymbolImage", ...(label ? { role:"img", "aria-label":label } : { "aria-hidden":true }) });
  for (const part of parts) {
    const shape = document.createElementNS(svg.namespaceURI,part.shape);
    attributes(shape,part.attributes);
    svg.append(shape);
  }
  return svg;
}

// Grid layout needs a CSS timing function. Sample the same spring used by
// the JS motion engine, including nonuniform time steps.
const splitSpring = springKeyframes(Spring.smooth({duration:.27}), {from:0,to:1});
const splitTiming = "linear(" + splitSpring.frames.map(({value,offset}) =>
  value.toFixed(5) + " " + (offset*100).toFixed(3) + "%").join(",") + ")";

/** Include once in the document or shadow root. Zero-specificity defaults
 * allow responsive styles to adjust layouts without inline overrides. */
export const viewCSS = stackCSS + tabAccessoryCSS + barCSS + `
:where([data-view="NavigationSplitView"],[data-view="FullScreenCover"],[data-ui-tab-layout],[data-ui-focus-lift]) {
  --ui-ease:cubic-bezier(.2,.8,.24,1);
  --ui-duration:${splitSpring.duration}s;
}
@supports (transition-timing-function:linear(0,1)) {
  :where([data-view="NavigationSplitView"],[data-view="FullScreenCover"],[data-ui-tab-layout],[data-ui-focus-lift]) { --ui-ease:${splitTiming} }
}
:where([data-view="NavigationSplitView"]) {
  display:grid; height:100%; min-width:0; overflow:hidden;
  grid-template-columns:var(--ui-sidebar-width,210px) minmax(0,1fr) var(--ui-inspector-width,0px);
  grid-template-rows:minmax(0,1fr);
  transition:grid-template-columns var(--ui-duration) var(--ui-ease);
}
:where([data-view="NavigationSplitView"][data-ui-inspecting]),
:where([data-view="NavigationSplitView"]:has(> [data-column="inspector"][open]:not(:modal,[data-ui-dismissing]))) {
  --ui-inspector-width:var(--ui-inspector-column-width,280px);
}
:where([data-view="NavigationSplitView"] > [data-column="inspector"]:not(:modal)) {
  position:relative; inset:auto; margin:0; width:100%; height:100%;
}
:where([data-column]) { min-width:0; min-height:0 }
:where([data-column="sidebar"]) { grid-area:1/1; overflow:auto; isolation:isolate; position:relative }
:where([data-column="detail"],[data-column="toolbar"]) { grid-area:1/2 }
:where([data-column="toolbar"]) { align-self:end; position:relative }
:where([data-column="inspector"]) { grid-area:1/3; overflow:hidden; isolation:isolate }
:where([data-view="FullScreenCover"] > [data-view="Inspector"][data-ui-handoff]) {
  filter:opacity(var(--ui-inspector-visibility,1));
}
@media (prefers-reduced-motion:no-preference) {
  /* A docked pane tracks the edge of its column. In a full screen cover,
     the primary content moves first and the inspector fades into its space. */
  :where([data-view="Inspector"]) {
    translate:100% 0; pointer-events:none;
    transition:translate var(--ui-duration) var(--ui-ease);
  }
  :where([data-view="Inspector"][open]:not([data-ui-dismissing])) { translate:0; pointer-events:auto }
  :where([data-view="FullScreenCover"] > [data-view="Inspector"]) {
    translate:26px 0; opacity:0;
    transition:opacity .1s ease-out, translate .13s ease-out;
  }
  :where([data-view="FullScreenCover"] > [data-view="Inspector"][open]:not([data-ui-dismissing])) {
    translate:0; opacity:1;
    transition:opacity .26s ease-in-out .075s, translate .35s var(--ui-ease) .06s;
  }
  @starting-style {
    :where([data-view="Inspector"][open]:not([data-ui-transferring])) { translate:100% 0 }
    :where([data-view="FullScreenCover"] > [data-view="Inspector"][open]:not([data-ui-transferring])) { translate:26px 0; opacity:0 }
  }
  :where([data-view="Inspector"][data-ui-transferring]) { transition:none }
}
@media(prefers-reduced-motion:reduce) { [data-view="NavigationSplitView"] { transition:none } }
:where([data-view="VStack"],[data-view="HStack"],[data-view="Toolbar"],[data-view="TabBar"]) {
  display:flex; align-items:center; min-inline-size:0;
}
:where([data-view="VStack"]) { flex-direction:column }
:where([data-view="Grid"]) { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) }
:where([data-view="ScrollView"],[data-view="LazyVStack"]) { overflow:auto }
:where([data-view="Button"],[data-view="Slider"],[data-view="TextField"]) {
  font:inherit; margin:0; touch-action:manipulation;
}
:where([data-view="Button"],[data-view="Slider"],[data-view="TextField"]):where(:not([data-glass])) { color:inherit }
:where([data-view="Button"]:not([data-glass])) { background:transparent; border-radius:12px }
:where([data-view="Button"]) {
  display:inline-flex; align-items:center; justify-content:center; cursor:pointer;
  padding:0; border:none; user-select:none; -webkit-user-select:none;
}
:where([data-view="Button"]:disabled) { cursor:default; opacity:.6 }
:where([data-view="Button"],[data-view="Slider"]):focus-visible {
  outline:3px solid var(--ui-focus,#4694fa); outline-offset:1px;
}
:where([data-view="Picker"]) {
  display:flex; min-width:0; box-sizing:border-box; padding:3px;
  min-height:var(--ui-control-height,44px); border-radius:var(--ui-corner-radius,22px);
  background:rgb(128 128 136 / .18);
}
:where([data-view="Picker"] > label) {
  position:relative; flex:1; min-width:0; display:grid; place-items:center;
  padding:2px 5px; text-align:center; overflow-wrap:anywhere; font-weight:550;
  border-radius:max(0px,calc(var(--ui-corner-radius,22px) - 3px));
  cursor:pointer; user-select:none; -webkit-user-select:none; touch-action:manipulation;
}
:where([data-view="PickerInput"]) {
  position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0; cursor:inherit;
}
:where([data-view="Picker"] > label:has(:disabled)) { opacity:.5; cursor:default }
:where([data-view="Picker"] > label:hover:has(:enabled)) { background:rgb(128 128 136 / .12) }
:where([data-view="Picker"] > label:has(:checked)) {
  background:var(--ui-picker-tint,light-dark(white,#515156)); color:var(--ui-picker-ink,inherit);
  box-shadow:0 1px 3px #0002;
}
:where([data-view="Picker"] > label:active:has(:enabled)) { opacity:.75 }
:where([data-view="Picker"] > label:has(:focus-visible)) {
  outline:2px solid var(--ui-focus,var(--ui-tint,#4694fa)); outline-offset:-2px;
}
@media (forced-colors:active) {
  :where([data-view="Picker"] > label:has(:checked)) { border:2px solid Highlight }
}
${typographyCSS}
${focusLiftCSS}
${sliderCSS}
:where([data-view="FullScreenCover"],[data-view="Inspector"]) {
  box-sizing:border-box;
  border:0; padding:0; margin:0; width:100%; height:100%; max-width:none; max-height:none;
  background:transparent; color:inherit; overflow:hidden; overscroll-behavior:contain;
}
:where([data-view="FullScreenCover"][data-ui-inspecting]) {
  padding-inline-end:var(--ui-cover-inspector-width,50%);
}
:where([data-view="FullScreenCover"] > [data-view="Inspector"]) {
  position:absolute; inset-block:0; inset-inline:auto 0; width:var(--ui-cover-inspector-width,50%);
}
:where([data-view="FullScreenCover"] > [data-view="Inspector"][data-ui-dismissing]) {
  z-index:-1;
}
@media (prefers-reduced-motion:no-preference) {
  :where([data-view="FullScreenCover"]) { transition:padding-inline-end var(--ui-duration) var(--ui-ease) }
}
:where([data-view="FullScreenCover"],[data-view="Inspector"])::backdrop { background:transparent }
:where([data-view][hidden]) { display:none }
`;

const installed = new WeakMap<Node,{sheet:HTMLStyleElement; users:number}>();
export function installViewStyles(root: Document | ShadowRoot = document) {
  const container = "head" in root ? root.head : root;
  let entry = installed.get(container);
  if (!entry) {
    const sheet = container.ownerDocument.createElement("style");
    sheet.textContent = viewCSS;
    container.prepend(sheet);
    installed.set(container,entry={sheet,users:0});
  }
  entry.users++;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (!--entry.users) {
      entry.sheet.remove();
      installed.delete(container);
    }
  };
}

const explicitGlass = new WeakSet<HTMLElement>();
const glassOptions = new WeakMap<HTMLElement,GlassSurfaceOptions>();
type Setup = (node:HTMLElement) => {dispose():void};
const modifiers = new WeakMap<HTMLElement,Setup[]>();
function modifier<T extends HTMLElement>(node:T, setup:Setup):T {
  const pending = modifiers.get(node) ?? [];
  pending.push(setup);
  modifiers.set(node,pending);
  return node;
}

/** Apply a live material in a capsule, circle or rounded rectangle. */
export function glassEffect<T extends HTMLElement>(node:T, options:GlassSurfaceOptions):T;
export function glassEffect<T extends HTMLElement>(node:T, material?:"regular"|"clear", radius?:number):T;
export function glassEffect<T extends HTMLElement>(
  node:T, material:"regular"|"clear"|GlassSurfaceOptions = "regular", radius?:number,
):T {
  const options:GlassSurfaceOptions = typeof material === "object" ? { ...material } :
    radius === undefined ? { material } : { material, radius };
  const viewRadius = cornerRadii.get(node);
  if (viewRadius !== undefined) options.radius ??= viewRadius;
  const style = node.dataset.uiCornerStyle;
  if (style === "continuous" || style === "circular") options.cornerStyle ??= style;
  if (options.radius !== undefined && (!Number.isFinite(options.radius) || options.radius < 0)) {
    throw new RangeError("Invalid glass radius");
  }
  explicitGlass.add(node);
  if (!glassOptions.has(node)) modifier(node, host => attachGlassSurface(host,glassOptions.get(host)!));
  glassOptions.set(node,options);
  return node;
}

export function clipShape<T extends HTMLElement>(node:T, shape:ContinuousShapeOptions):T {
  return modifier(node, host => attachContinuousShape(host,shape));
}

/** Trace a container's continuous corners without tinting the artwork inside. */
export function artworkEdge<T extends HTMLElement>(face:T):T {
  return modifier(face, bindArtworkEdge);
}

/** Lift a button's artwork independently of its caption. Use an unclipped
 * wrapper around a single positioned, continuously rounded face. */
export function focusLift<T extends HTMLElement>(surface:T, {glassEdge = false}:{glassEdge?:boolean} = {}):T {
  surface.dataset.uiFocusLift = "";
  if (glassEdge) modifier(surface, bindGlassEdge);
  return modifier(surface, bindFocusLift);
}

// A nested mount can be seen by both its own observer and its parent.
// Keep one set of modifiers and one automatic contour per live view.
const mounted = new WeakMap<HTMLElement,{ users:number; bindings:ReturnType<Setup>[] }>();
function release(host:HTMLElement) {
  const state = mounted.get(host);
  if (!state || --state.users) return;
  mounted.delete(host);
  for (const binding of state.bindings.reverse()) binding.dispose();
}

function retain(host:HTMLElement) {
  const current = mounted.get(host);
  if (current) { current.users++; return true; }
  const setups = modifiers.get(host);
  const kind = host.dataset.view;
  if (!kind && !setups) return false;
  const bindings: ReturnType<Setup>[] = [];
  mounted.set(host,{users:1,bindings});
  try {
    for (const setup of setups ?? []) bindings.push(setup(host));
    // Materials, explicitly shaped views and native sliders own their
    // paint layers. A second clip would cut off the rim or thumb.
    if (kind && !host.hasAttribute("data-glass") && kind !== "Slider" && kind !== "GlassSurface"
        && kind !== "ArtworkBackdrop" && kind !== "ArtworkEdge" && kind !== "BackgroundExtension") {
      bindings.push(attachAutomaticCorners(host));
    }
    return true;
  } catch (error) { release(host); throw error; }
}

/** Follow the mounted hierarchy, including later insertions. Reordering or
 * moving views between columns does not tear down their live modifiers. */
export function mountView(parent:HTMLElement | ShadowRoot, ...roots:HTMLElement[]) {
  const root = parent.getRootNode();
  const removeStyles = installViewStyles("host" in root ? root as ShadowRoot : parent.ownerDocument);
  const win = parent.ownerDocument.defaultView!;
  const live = new Set<HTMLElement>();
  function visit(host:HTMLElement, adding:boolean) {
    if (adding) {
      if (!live.has(host) && retain(host)) live.add(host);
    } else if (live.delete(host)) release(host);
  }
  function walk(node:Node, adding:boolean) {
    if (!(node instanceof win.HTMLElement)) return;
    // Setup can synchronously insert rows. Conversely, disposal can
    // remove an entire subtree. Traverse in lifecycle order in both cases.
    if (adding) visit(node,true);
    for (const child of Array.from(node.children)) walk(child,adding);
    if (!adding) visit(node,false);
  }
  const observer = new win.MutationObserver(records => {
    const changed = new Set<Node>();
    for (const record of records) {
      for (const node of record.removedNodes) changed.add(node);
      for (const node of record.addedNodes) changed.add(node);
    }
    for (const node of changed) walk(node, roots.some(root => root.contains(node)));
  });
  const dispose = () => {
    observer.disconnect();
    for (const host of [...live].reverse()) release(host);
    live.clear();
    for (const node of roots) if (node.parentNode === parent) node.remove();
    removeStyles();
  };
  try {
    parent.append(...roots);
    for (const node of roots) {
      walk(node,true);
      observer.observe(node,{subtree:true,childList:true});
    }
  } catch (error) { dispose(); throw error; }
  return {dispose};
}
