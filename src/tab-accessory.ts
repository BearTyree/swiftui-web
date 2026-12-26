import { roundedRectangle } from "./geometry.js";
import type { Binding } from "./state.js";
import { attachTabBarMinimizeBehavior, type TabBarMinimizeOptions } from "./tab-bar-minimize.js";

export interface TabAccessoryOptions {
  readonly scrollView: HTMLElement;
  readonly selection: Binding<string>;
  readonly tabBarMinimizeBehavior?: TabBarMinimizeOptions["behavior"];
  /** Repeated selections are included, e.g. to scroll back to the top. */
  readonly onSelect?: (value:string, repeated:boolean) => void;
}

/** Keep a single accessory and a single set of tab buttons in both layouts. */
export function bindTabAccessory(
  host:HTMLElement, bar:HTMLElement, buttons:HTMLButtonElement[], search:HTMLButtonElement | undefined,
  { scrollView, selection, tabBarMinimizeBehavior = "never", onSelect }: TabAccessoryOptions,
) {
  const tabs = search ? [...buttons,search] : buttons;
  let selected = buttons[0]!;
  function update(minimized:boolean) {
    const value = selection.wrappedValue;
    const index = buttons.findIndex(button => button.dataset.nav === value);
    if (index >= 0) selected = buttons[index]!;
    bar.style.setProperty("--ui-tab-index",String(Math.max(index,0)));
    bar.toggleAttribute("data-ui-searching",value === search?.dataset.nav);
    if (minimized && bar.contains(host.ownerDocument.activeElement)) selected.focus({preventScroll:true});
    for (const tab of tabs) {
      const primary = tab === selected;
      tab.toggleAttribute("data-ui-primary",primary);
      tab.inert = minimized && !primary && tab !== search;
      if (tab.dataset.nav === value) tab.setAttribute("aria-current","page");
      else tab.removeAttribute("aria-current");
    }
  }
  const behavior = attachTabBarMinimizeBehavior(scrollView, host, {
    behavior:tabBarMinimizeBehavior, onChange:update,
  });
  const changed = selection.onChange(() => { behavior.expand(); update(false); });
  // The selection sits inside the bar's padding. Use the content box so the
  // path follows fractional widths throughout a fold without layout reads.
  const shape = "--ui-tab-selection-shape";
  const previousShape = bar.style.getPropertyValue(shape);
  const previousPriority = bar.style.getPropertyPriority(shape);
  const view = bar.ownerDocument.defaultView!;
  const resize = view.ResizeObserver && new view.ResizeObserver(([entry]) => {
    if (!entry) return;
    const {width:rowWidth,height} = entry.contentRect;
    const width = rowWidth / buttons.length;
    if (!width || !height) return;
    bar.style.setProperty(shape, width === height ? "circle(50%)" :
      roundedRectangle({width,height,cornerRadius:Math.min(width,height)/2}).clipPath);
  });
  resize?.observe(bar);
  function activate(event:Event) {
    const button = event.currentTarget as HTMLButtonElement;
    const value = button.dataset.nav!;
    const expandOnly = behavior.isMinimized && button !== search;
    behavior.expand();
    if (expandOnly) return;
    const repeated = selection.wrappedValue === value;
    selection.wrappedValue = value;
    onSelect?.(value,repeated);
  }
  function keyboard(event:KeyboardEvent) {
    if (event.key === "Tab" && behavior.isMinimized) behavior.expand();
  }
  update(false);
  for (const tab of tabs) tab.addEventListener("click",activate);
  host.addEventListener("keydown",keyboard);
  return { dispose() {
    resize?.disconnect();
    bar.style.setProperty(shape,previousShape,previousPriority);
    changed();
    behavior.dispose();
    for (const tab of tabs) {
      tab.removeEventListener("click",activate);
      tab.inert = false;
    }
    host.removeEventListener("keydown",keyboard);
  }};
}

export const tabAccessoryCSS = `
@property --ui-tab-placement { syntax:"<number>"; inherits:true; initial-value:0 }
[data-ui-tab-layout] { min-width:0; pointer-events:none; position:relative; justify-content:center }
[data-ui-tab-layout] > * { pointer-events:auto }
[data-ui-tab-layout] > :is([data-view=TabBar],[data-ui-search]) { display:none }
@media(min-width:761px) {
  /* A wide accessory can span multiple covers and their lettering. Diffuse
     the sampled art as well as the live backdrop beneath the controls. */
  [data-ui-tab-layout] > [data-ui-accessory] {
    width:min(100%,var(--ui-accessory-max-width,700px)); min-width:0;
    --glass-blur:20px; --glass-artwork-blur:7px; --glass-saturation:120%;
    --glass-tint:#262629ad; --glass-contrast:.50; --glass-brightness:.53;
    --glass-rim-top:#ffffff62; --glass-rim-shoulder:#ffffff32;
    --glass-rim-side:#ffffff25; --glass-rim-bottom:#ffffff45;
  }
}
@media(max-width:760px) {
  [data-ui-tab-layout] {
    /* One interruptible progress value drives all three surfaces. Make
       room between the two buttons before dropping the player into it. */
    --ui-tab-placement:0;
    --ui-fold:clamp(0,calc(var(--ui-tab-placement) / .62),1);
    --ui-drop:clamp(0,calc((var(--ui-tab-placement) - .60) / .40),1);
    --ui-side-size:calc(var(--ui-tab-height) + (var(--ui-accessory-height) - var(--ui-tab-height)) * var(--ui-fold));
    --ui-tab-gap:8px;
    --ui-tab-height:clamp(54px,15.35vw,62px);
    --ui-tab-inset:max(13px,var(--ui-safe-bottom,env(safe-area-inset-bottom,0px)));
    --ui-accessory-height:46px;
    --ui-tab-side:calc(var(--ui-accessory-height) + var(--ui-tab-gap));
    --ui-tab-selected:#ffffff26;
    --ui-tab-search-space:calc(var(--ui-tab-height) + var(--ui-tab-gap));
    --ui-search-inline:var(--ui-tab-side);
    --ui-timing:var(--ui-duration,.36s) var(--ui-ease,cubic-bezier(.2,.8,.24,1));
    transition:--ui-tab-placement var(--ui-timing);
    display:block; width:min(calc(100% - clamp(34px,12vw,48px)),500px); justify-self:center;
    height:calc(var(--ui-tab-height) + var(--ui-tab-gap) + var(--ui-accessory-height));
    margin:0 auto var(--ui-tab-inset); padding:0;
  }
  [data-ui-tab-layout][data-minimized] { --ui-tab-placement:1 }
  [data-ui-tab-layout]:not(:has([data-ui-search])) { --ui-tab-search-space:0px; --ui-search-inline:0px }
  [data-ui-tab-layout]::before {
    content:""; position:absolute; pointer-events:none; z-index:-1; bottom:calc(-1 * var(--ui-tab-inset)); left:50%;
    width:100vw; height:calc(100% + var(--ui-tab-inset) + 24px); translate:-50% 0;
    background:linear-gradient(transparent 38%,var(--ui-edge-color,#232323) 100%);
    opacity:calc(1 - var(--ui-fold));
  }
  [data-ui-tab-layout] > :is([data-view=TabBar],[data-ui-search],[data-ui-accessory]) {
    display:flex; position:absolute; bottom:0; box-sizing:border-box;
    height:var(--ui-side-size); min-width:0; border-radius:999px;
    /* Tint the displaced pixels directly. Blending with the backdrop
       can reveal an unbent copy of the artwork in some renderers. */
    --glass-tint:#2424268c; --glass-contrast:.9; --glass-brightness:.61;
    --glass-rim-top:#ffffff86; --glass-rim-shoulder:#ffffff60; --glass-rim-side:#ffffff36; --glass-rim-bottom:#ffffff54;
    box-shadow:0 6px 24px #14141920;
  }
  [data-ui-tab-layout] > [data-ui-accessory] {
    left:calc(var(--ui-tab-side) * var(--ui-fold));
    width:calc(100% - (var(--ui-tab-side) + var(--ui-search-inline)) * var(--ui-fold));
    bottom:calc((var(--ui-tab-height) + var(--ui-tab-gap)) * (1 - var(--ui-drop)));
    height:var(--ui-accessory-height); z-index:1; align-items:center;
  }
  [data-ui-tab-layout] > [data-ui-search] {
    width:var(--ui-side-size); right:0; justify-content:center; align-items:center;
  }
  [data-ui-tab-layout] > [data-view=TabBar] {
    left:0; align-items:stretch; padding:4px;
    width:calc((100% - var(--ui-tab-search-space)) * (1 - var(--ui-fold)) + var(--ui-accessory-height) * var(--ui-fold));
  }
  [data-ui-tab-layout] [data-view=TabBar]::before {
    content:""; position:absolute; top:4px; bottom:4px; left:4px; z-index:0;
    clip-path:var(--ui-tab-selection-shape,inset(0 round 999px));
    width:calc((100% - 8px) / var(--ui-tab-count)); background:var(--ui-tab-selected);
    translate:calc(100% * var(--ui-tab-index,0)) 0;
    transition:translate var(--ui-timing),opacity .14s;
  }
  [data-ui-tab-layout] [data-ui-searching]::before,
  [data-ui-tab-layout][data-minimized] [data-view=TabBar]::before { opacity:0 }
  [data-ui-tab-layout] [data-view=TabBar] button {
    position:relative; flex:1 1 0; flex-direction:column; gap:2px; min-width:0;
    border-radius:999px; font-size:clamp(10px,2.85vw,12px); font-weight:500; line-height:1.1;
    transition:color .18s;
  }
  [data-ui-tab-layout] [data-view=TabBar] button > span {
    opacity:clamp(0,1 - var(--ui-fold) * 2,1);
    max-height:calc(16px * (1 - var(--ui-fold)));
  }
  [data-ui-tab-layout] [data-view=TabBar] svg { flex:none }
  [data-ui-tab-layout] [data-nav][aria-current] { color:var(--ui-tab-accent,#ff516d) }
  [data-ui-tab-layout] [data-view=TabBar] button:not([data-ui-primary]) {
    flex-grow:calc(1 - var(--ui-fold)); opacity:clamp(0,1 - var(--ui-fold) * 2.5,1);
  }
  [data-ui-tab-layout][data-minimized] [data-view=TabBar] button { gap:0 }
}
@media(max-width:760px) and (prefers-color-scheme:light) {
  [data-ui-tab-layout] {
    color-scheme:light; --glass-ink:#100e11; --ui-tab-accent:#be073b; --ui-edge-color:#fff;
    --ui-tab-selected:#26233020; --glass-solid:#f4f4f6;
  }
  [data-ui-tab-layout] > [data-glass] {
    --glass-rim-shoulder:#ffffffbd; --glass-tint:#f6f6f690; --glass-contrast:.5; --glass-brightness:1.27;
    --glass-rim-top:#ffffffed; --glass-rim-side:#ffffffa8; --glass-rim-bottom:#ffffffd1;
    box-shadow:0 5px 24px #17182328;
  }
}
@media(prefers-contrast:more),(forced-colors:active),(prefers-reduced-transparency:reduce) {
  [data-ui-tab-layout] > [data-glass] { box-shadow:none; outline:1px solid currentColor }
}
@media(prefers-reduced-motion:reduce) {
  [data-ui-tab-layout], [data-ui-tab-layout] > *, [data-ui-tab-layout] [data-view=TabBar] button,
  [data-ui-tab-layout] [data-view=TabBar] button > span, [data-ui-tab-layout] [data-view=TabBar]::before { transition:none }
}
`;
