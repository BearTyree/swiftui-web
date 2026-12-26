import { Spring } from "./spring.js";
import { observeCornerRadius } from "./automatic-corners.js";
import { drawGlassContour, glassRadii } from "./glass-contour.js";

export function bindGlassEdge(surface:HTMLElement) {
  const face = surface.firstElementChild;
  if (!(face instanceof surface.ownerDocument.defaultView!.HTMLElement))
    throw new TypeError("A glass edge needs a positioned artwork face");
  return bindArtworkEdge(face,surface);
}

// Reuse the contour of a clear control, without sampling, blurring or
// tinting the picture. The measured size excludes the pointer tilt.
export function bindArtworkEdge(face:HTMLElement, lift?:HTMLElement) {
  const edge = face.ownerDocument.createElement("span");
  edge.dataset.view = "ArtworkEdge";
  edge.dataset.uiArtworkEdge = lift ? "lift" : "hairline";
  edge.setAttribute("aria-hidden","true");
  face.append(edge);
  let last = "";
  const corners = observeCornerRadius(face,(radii,width,height) => {
    const key = [width,height,...radii].join("/");
    if (!width || !height || last === key) return;
    last = key;
    drawGlassContour(edge,width,height,glassRadii(radii,width,height),
      face.dataset.uiCornerStyle === "circular" ? "circular" : "continuous");
    lift?.style.setProperty("--ui-lift-corners", edge.style.getPropertyValue("--ui-glass-shoulders"));
  });
  return {dispose() {
    corners.dispose();
    edge.remove();
    lift?.style.removeProperty("--ui-lift-corners");
  }};
}

const follow = Spring.smooth({duration:.38});
const axis = () => ({value:0, velocity:0, target:0});
const normalized = (fraction:number) => Math.max(-1, Math.min(1, fraction * 2 - 1));

function advance(a:ReturnType<typeof axis>, time:number) {
  const sample = follow.sample({from:a.value, to:a.target, initialVelocity:a.velocity, time});
  if (Math.abs(sample.value - a.target) < .0005 && Math.abs(sample.velocity) < .01) {
    a.value = a.target;
    a.velocity = 0;
    return false;
  }
  a.value = sample.value;
  a.velocity = sample.velocity;
  return true;
}

// Only a fine pointer can steer the tilt. Keyboard and remote focus keep
// the face level, and a touch scroll never starts tracking the artwork.
export function bindFocusLift(surface:HTMLElement) {
  const win = surface.ownerDocument.defaultView!;
  const reduce = win.matchMedia("(prefers-reduced-motion: reduce)");
  const x = axis(), y = axis();
  let frame = 0, last = 0;
  let pointer:PointerEvent | undefined;

  // Integrate the two axes once per frame. Retarget the existing spring
  // on reversal and on exit so the reflection and tilt share one position.
  function update(now:number) {
    frame = 0;
    if (pointer) {
      const rect = surface.getBoundingClientRect();
      if (rect.width && rect.height) {
        x.target = normalized((pointer.clientX - rect.left) / rect.width);
        y.target = normalized((pointer.clientY - rect.top) / rect.height);
      }
      pointer = undefined;
    }
    // A delayed frame should never catch up by crossing the whole image.
    const time = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
    last = now;
    const movingX = advance(x,time), movingY = advance(y,time);
    if (movingX || movingY) frame = win.requestAnimationFrame(update);
    else if (!x.target && !y.target) return reset();
    surface.style.setProperty("--ui-lift-x", x.value.toFixed(4));
    surface.style.setProperty("--ui-lift-y", y.value.toFixed(4));
  }
  function schedule() {
    if (frame) return;
    last = win.performance.now();
    frame = win.requestAnimationFrame(update);
  }
  function move(event:PointerEvent) {
    if (!event.isPrimary || event.pointerType === "touch" || reduce.matches) return;
    pointer = event;
    surface.removeAttribute("data-ui-lift-returning");
    schedule();
  }
  function leave() {
    pointer = undefined;
    x.target = y.target = 0;
    if (!x.value && !y.value && !x.velocity && !y.velocity) return reset();
    // A card may lose hover or selection before the tilt has settled.
    const control = surface.parentElement;
    if (control && control.getAttribute("aria-current") !== "false" && control.getAttribute("aria-selected") !== "false")
      surface.setAttribute("data-ui-lift-returning","");
    schedule();
  }
  function reset() {
    win.cancelAnimationFrame(frame);
    frame = 0;
    pointer = undefined;
    x.target = x.value = x.velocity = y.target = y.value = y.velocity = 0;
    surface.removeAttribute("data-ui-lift-returning");
    surface.style.removeProperty("--ui-lift-x");
    surface.style.removeProperty("--ui-lift-y");
  }
  surface.addEventListener("pointermove", move, {passive:true});
  surface.addEventListener("pointerleave", leave);
  surface.addEventListener("pointercancel", leave);
  reduce.addEventListener("change", reset);
  return {dispose() {
    reset();
    surface.removeEventListener("pointermove", move);
    surface.removeEventListener("pointerleave", leave);
    surface.removeEventListener("pointercancel", leave);
    reduce.removeEventListener("change", reset);
  }};
}

// A resting pointer must not light a second item during arrow navigation.
const keyboardGroup = ':is([data-view="Grid"],[data-view="ScrollView"]):has(:focus-visible > [data-ui-focus-lift])';
const hover = `:hover:not([aria-current],[aria-selected],${keyboardGroup} *)`;
const active = `:is(:focus-visible,[aria-current="true"],[aria-selected="true"],${hover})`;
const raised = `:where(${active}:not(:disabled,[aria-disabled="true"]) > [data-ui-focus-lift])`;
// Keep the shadow on the outer layer and the light inside the clipped
// face. The parent still owns its normal hit box and press animation.
export const focusLiftCSS = `
:where([data-ui-focus-lift]) {
  transition:scale var(--ui-duration) var(--ui-ease), translate var(--ui-duration) var(--ui-ease), filter .2s ease;
}
/* A gradient's center jumps when the pointer coordinates clear. Move a
   double-size light layer on the same spring as the tilt instead. In this
   layer the resting point (50%, 6%) is (50%, 28%) and travel is halved. */
:where([data-ui-focus-lift] > :only-child) { overflow:clip }
:where([data-ui-focus-lift] > :only-child)::after {
  content:""; position:absolute; inset:-50%; pointer-events:none;
  background:radial-gradient(ellipse 37.5% 47.5% at 50% 28%, rgb(255 255 255 / 15%), transparent 85%);
  transform:translate(calc(var(--ui-lift-x,0) * 23%),calc(var(--ui-lift-y,0) * 18%));
  opacity:0; transition:opacity .2s ease;
}
:where(:has(> [data-ui-focus-lift])):focus-visible { outline:none }
${raised} {
  filter:brightness(1.04) drop-shadow(0 5px 7px rgb(0 0 0 / calc(50% * var(--ui-lift-intensity,1))));
  translate:0 var(--ui-lift-offset,-3px);
  scale:var(--ui-lift-scale,1.055);
}
${raised}, :where([data-ui-lift-returning]) {
  transform:perspective(1050px) rotateX(calc(var(--ui-lift-y,0) * -3deg * var(--ui-lift-intensity,1)))
    rotateY(calc(var(--ui-lift-x,0) * 2.5deg * var(--ui-lift-intensity,1)));
}
${raised} > :where(:only-child)::after { opacity:var(--ui-lift-intensity,1) }
/* Only the perimeter receives the bevel. A directional reflection on the
   upper left and lower right falls away along the sides. */
:where([data-ui-focus-lift]:has(> :only-child > [data-ui-artwork-edge="lift"]))::before {
  content:""; position:absolute; inset:1px; pointer-events:none;
  opacity:var(--ui-lift-intensity,1);
  border-radius:var(--ui-lift-corners);
  box-shadow:0 3px 9px #0006, 0 1px 3px #0007;
}
:where([data-ui-artwork-edge]) {
  position:absolute; inset:0; pointer-events:none;
}
:where([data-ui-artwork-edge="lift"]) {
  opacity:var(--ui-lift-intensity,1);
  border-radius:var(--ui-glass-shoulders);
  box-shadow:inset 0 0 2px #0009, inset 0 2px 5px #ffffff38, inset 0 -2px 5px #0004;
}
:where([data-ui-artwork-edge])::after {
  content:""; position:absolute; inset:0;
  clip-path:var(--ui-glass-rim,inset(50%));
  mask-image:var(--ui-edge-light,none);
}
/* A fine inset reflection defines the edge of a still image. Keep it
   independent of the hover light and the shadow of a lifted tile. */
:where([data-view]:has(> [data-ui-artwork-edge="hairline"])) { position:relative }
:where([data-ui-artwork-edge="hairline"])::after {
  background:linear-gradient(155deg,light-dark(#0003,#ffffff48),light-dark(#0002,#ffffff29) 52%,light-dark(#0003,#ffffff3d));
}
:where([data-ui-artwork-edge="lift"])::after {
  background:
    radial-gradient(ellipse 63% 76% at calc(14% + var(--ui-lift-x,0)*28%) 0%, #ffffffe6, transparent),
    radial-gradient(ellipse 55% 70% at calc(86% - var(--ui-lift-x,0)*23%) 100%, #ffffffad, transparent),
    linear-gradient(170deg,#ffffff94,#ffffff18 38%,#08081155 60%,#ffffff60);
}
@media (prefers-reduced-motion:reduce) {
  :where([data-ui-focus-lift]) { transform:none; scale:none; translate:none; transition:none }
  :where([data-ui-focus-lift] > :only-child)::after { transform:none; transition:none }
}
@media (forced-colors:active), (prefers-contrast:more) {
  :where(:has(> [data-ui-focus-lift])):focus-visible { outline:3px solid Highlight }
  :where([data-ui-focus-lift] > :only-child)::after,
  :where([data-ui-focus-lift])::before, :where([data-ui-artwork-edge]) { display:none }
}
`;
