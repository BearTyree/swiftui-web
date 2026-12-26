import { attachGlassSurface, type GlassSurfaceOptions } from "./backdrop.js";
import { attachScrollEffect, type ScrollEffectOptions } from "./scroll-effect.js";

export const barCSS = `
:where([data-ui-bar]:not([data-ui-tab-layout] > *)) { display:flex; align-items:center; gap:8px; padding:5px; box-sizing:border-box }
:where([data-ui-bar]:not([data-ui-tab-layout] > *) > button) { min-height:38px; min-width:38px; padding-inline:10px }
:where([data-ui-bar]) > button:where([data-ui-bar-ink="white"]) { color:var(--glass-ink,white) }
:where([data-ui-bar]) > button:where([data-ui-bar-ink="black"]) { color:var(--glass-ink,black) }
:where([data-ui-bar]:not([data-ui-tab-layout] > *)[data-view="TabBar"] > button) { flex:1; flex-direction:column }
:where([data-ui-bar]:not([data-ui-tab-layout] > *)[data-view="TabBar"] > button[aria-current]) { background:#8884; border-radius:999px }
:where([data-ui-scroll-edge]) { position:sticky; top:0; z-index:1; isolation:isolate }
:where([data-ui-scroll-edge])::before {
  content:""; position:absolute; inset:0 calc(-1 * var(--ui-edge-inset,0px)); z-index:-1;
  pointer-events:none; background:var(--ui-edge-background,Canvas);
  background:var(--ui-edge-background,color-mix(in srgb,Canvas 72%,transparent));
  border-bottom:1px solid var(--ui-edge-divider,#80808042);
  -webkit-backdrop-filter:blur(22px) saturate(160%); backdrop-filter:blur(22px) saturate(160%);
  opacity:var(--ui-scroll-progress,0)
}
@media (prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active) {
  :where([data-ui-scroll-edge])::before { background:Canvas; -webkit-backdrop-filter:none; backdrop-filter:none }
}
`;

/** Only a bar that owns its material paints a lens. A positioning layer
 * around other glass groups can opt out without disabling its children. */
export function attachBar(host:HTMLElement, glass:boolean | GlassSurfaceOptions = true) {
  if (!glass || host.hasAttribute("data-glass")) return { dispose() {} };
  const surface = attachGlassSurface(host,glass === true ? {} : glass);
  host.setAttribute("data-ui-bar","");
  return {dispose() {
    surface.dispose();
    host.removeAttribute("data-ui-bar");
  }};
}

/** Fade the edge of a sticky toolbar as content scrolls underneath.
 * --ui-scroll-progress can also drive the size of a large navigation title. */
export function attachScrollEdgeEffect(host:HTMLElement, scroller:HTMLElement, options:ScrollEffectOptions = {}) {
  const reduce = host.ownerDocument.defaultView!.matchMedia("(prefers-reduced-motion: reduce)");
  const property = "--ui-scroll-progress";
  const saved = host.style.getPropertyValue(property);
  const priority = host.style.getPropertyPriority(property);
  const effect = attachScrollEffect(scroller,({progress}) => {
    const value = String(reduce.matches ? Number(progress > .5) : progress);
    if (value !== host.style.getPropertyValue(property)) host.style.setProperty(property,value);
  },{end:68,...options});
  host.setAttribute("data-ui-scroll-edge","");
  reduce.addEventListener("change",effect.refresh);
  return {refresh:effect.refresh, dispose() {
    reduce.removeEventListener("change",effect.refresh);
    effect.dispose();
    host.removeAttribute("data-ui-scroll-edge");
    host.style.setProperty(property,saved,priority);
  }};
}
