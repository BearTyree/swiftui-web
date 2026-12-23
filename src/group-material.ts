import type { GlassBackdropOptions } from "./backdrop.js";

// A shared layer may only sample sources that all of its members allow.
export const glassSources = new WeakMap<HTMLElement,GlassBackdropOptions>();

export const containerCSS = `
:where([data-ui-glass-container]) { position:relative; isolation:isolate; display:inline-flex; align-items:center }
[data-ui-glass-group] {
  position:absolute; pointer-events:none; z-index:-1; box-sizing:border-box;
  --glass-blur:8px; --glass-saturation:145%;
}
[data-ui-glass-group] > [data-view="GlassSurface"] { z-index:0 }
[data-ui-glass-group="clear"] {
  --glass-rim-top:#ffffffac; --glass-rim-shoulder:#ffffff5c;
  --glass-rim-side:#ffffff23; --glass-rim-bottom:#ffffff92;
}
[data-ui-glass-group]::before, [data-ui-glass-group]::after { display:none }
[data-ui-glass-group] > [data-view="GlassSurface"]::after { clip-path:none; mask-image:var(--ui-group-rim) }
/* Keep each control's own tracking light, focus indicator and hit area.
   There is only one backdrop and one rim for each connected component. */
[data-ui-joined] { box-shadow:none }
[data-ui-joined] > [data-view="GlassSurface"] {
  background:transparent!important; -webkit-backdrop-filter:none!important; backdrop-filter:none!important
}
[data-ui-joined] > [data-view="GlassSurface"]::before { background:var(--ui-glass-light,none) }
[data-ui-joined] > [data-view="GlassSurface"]::after,
[data-ui-joined] > [data-view="GlassSurface"] > canvas { display:none }
`;
