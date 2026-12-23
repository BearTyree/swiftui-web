import { setUnionContour } from "./group-optics.js";
import { attachGlassBackdrop } from "./backdrop.js";
import { glassConnected, glassUnion, type GlassRect } from "./glass-union.js";
import { readCornerRadii } from "./automatic-corners.js";
import { glassRadii } from "./glass-contour.js";

import { glassSources } from "./group-material.js";
import type { GlassBackdropOptions } from "./backdrop.js";
export { containerCSS } from "./group-material.js";

export interface GlassEffectContainerOptions {
  /** Maximum gap between the edges of two joining lenses, in CSS pixels. */
  spacing?: number;
}

interface Member { node:HTMLElement; rect:GlassRect; material:"regular"|"clear"; tint:string; source:GlassBackdropOptions }
function compatible(a:Member,b:Member) {
  return a.material === b.material && a.tint === b.tint &&
    a.source.tint === b.source.tint && a.source.content === b.source.content &&
    a.source.artwork === b.source.artwork;
}
function connectedGroups(items:Member[],spacing:number) {
  const groups:Member[][] = [];
  while (items.length) {
    const group = [items.pop()!];
    for (const member of group) {
      for (let i=items.length-1;i>=0;i--) {
        const next = items[i]!;
        if (!compatible(member,next) || !glassConnected(member.rect,next.rect,spacing)) continue;
        group.push(next);
        items.splice(i,1);
      }
    }
    if (group.length > 1) groups.push(group);
  }
  return groups;
}

// Overlapping subpaths use nonzero winding. Punch a union out of the
// highlight with a luminance mask so the joins never show internal seams.
function rim(inner:string, width:number, height:number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><mask id="r"><rect width="100%" height="100%" fill="white"/><path d="${inner}"/></mask><rect width="100%" height="100%" mask="url(#r)" fill="white"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function plate(host:HTMLElement,member:Member) {
  const {material,source} = member;
  const layer = host.ownerDocument.createElement("div");
  const paint = host.ownerDocument.createElement("div");
  layer.dataset.uiGlassGroup = material;
  layer.dataset.view = paint.dataset.view = "GlassSurface";
  layer.setAttribute("aria-hidden","true");
  layer.style.cssText = "background:none;inset:auto;transform:none";
  layer.append(paint);
  host.prepend(layer);
  let last = "";
  let backdrop:ReturnType<typeof attachGlassBackdrop> | undefined;
  return {
    member,
    draw(group:Member[],spacing:number) {
      const rects = group.map(item => item.rect);
      const x = Math.min(...rects.map(r=>r.x)), y = Math.min(...rects.map(r=>r.y));
      const width = Math.max(...rects.map(r=>r.x+r.width))-x;
      const height = Math.max(...rects.map(r=>r.y+r.height))-y;
      const tint = group[0]!.tint;
      const key = JSON.stringify([tint,rects]);
      if (last === key && layer.parentNode === host) return;
      last = key;
      if (layer.parentNode !== host) host.prepend(layer);
      const local = rects.map(r=>({...r,x:r.x-x,y:r.y-y}));
      const path = glassUnion(local,spacing);
      const style = layer.style;
      style.left = x+"px"; style.top = y+"px";
      style.width = width+"px"; style.height = height+"px";
      style.clipPath = 'path("' + path + '")';
      style.setProperty("--glass-tint",tint);
      style.setProperty("--ui-group-rim",rim(glassUnion(local,spacing,.75),width,height));
      setUnionContour(paint,path,width,height);
      // The clip lives one layer above the optical sampling surface.
      if (backdrop) backdrop.refresh();
      else backdrop = attachGlassBackdrop(paint,{...source,material,radius:0});
    },
    dispose() { backdrop?.dispose(); setUnionContour(paint,"",0,0); layer.remove(); }
  };
}

export function attachGlassEffectContainer(host:HTMLElement,{spacing=16}:GlassEffectContainerOptions = {}) {
  if (!Number.isFinite(spacing) || spacing < 0) throw new RangeError("Invalid glass spacing");
  host.setAttribute("data-ui-glass-container","");
  const win = host.ownerDocument.defaultView!;
  let frame = 0;
  let disposed = false;
  const resize = new win.ResizeObserver(schedule);
  const seen = new Set<HTMLElement>();
  const plates:ReturnType<typeof plate>[] = [];
  function schedule() {
    if (!frame && !disposed) frame = win.requestAnimationFrame(refresh);
  }
  function refresh() {
    win.cancelAnimationFrame(frame);
    frame = 0;
    if (disposed) return;
    const members = Array.from(host.querySelectorAll<HTMLElement>("[data-glass]"))
      .filter(el=>el.parentElement?.closest("[data-ui-glass-container],[data-glass]") === host);
    for (const el of seen) if (!members.includes(el)) {
      el.removeAttribute("data-ui-joined");
      resize.unobserve(el);
      seen.delete(el);
    }
    const box = host.getBoundingClientRect();
    const sx = box.width / (host.offsetWidth || 1) || 1, sy = box.height / (host.offsetHeight || 1) || 1;
    const left = host.scrollLeft - host.clientLeft, top = host.scrollTop - host.clientTop;
    const items:Member[] = [];
    for (const node of members) {
      if (!seen.has(node)) { seen.add(node); resize.observe(node); }
      const rect = node.getBoundingClientRect();
      const css = win.getComputedStyle(node);
      if (!rect.width || !rect.height || css.visibility !== "visible" || css.opacity === "0") continue;
      const width=rect.width/sx, height=rect.height/sy;
      const corners=glassRadii(readCornerRadii(css),width,height);
      const material=node.dataset.glass === "clear" ? "clear" : "regular";
      const circular = node.dataset.uiCornerStyle;
      items.push({node,material,source:glassSources.get(node) ?? {},tint:css.getPropertyValue("--glass-tint") || (material === "clear" ? "#ffffff19" : "#30303385"),
        rect:{x:(rect.left-box.left)/sx+left,y:(rect.top-box.top)/sy+top,width,height,
          ...(typeof corners === "number" ? {radius:corners} : {radius:0,cornerRadii:corners}),
          ...(circular ? {circular:circular==="circular"} : {})}});
    }
    const groups = connectedGroups(items,spacing);
    const joined = new Set<HTMLElement>();
    groups.forEach((group,i)=>{
      const existing = plates[i];
      if (!existing || !compatible(existing.member,group[0]!)) {
        plates[i]?.dispose();
        plates[i] = plate(host,group[0]!);
      }
      plates[i]!.draw(group,spacing);
      for (const {node} of group) joined.add(node);
    });
    while (plates.length > groups.length) plates.pop()!.dispose();
    for (const el of seen) el.toggleAttribute("data-ui-joined",joined.has(el));
    host.toggleAttribute("data-ui-merged",!!groups.length);
    if (members.some(el=>el.getAnimations().some(a=>a.playState === "running"))) schedule();
  }
  const mutations = new win.MutationObserver(records=>{
    if (records.some(({target})=>target instanceof win.HTMLElement &&
        !target.closest('[data-view="GlassSurface"]'))) schedule();
  });
  mutations.observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:["data-glass","class","style","hidden"]});
  resize.observe(host);
  const events = ["transitionrun","transitionend","animationstart","animationend","scroll","pointerover","pointerout","pointerdown","pointerup","pointercancel","keydown","keyup"];
  for (const event of events) host.addEventListener(event,schedule,true);
  schedule();
  return {refresh, dispose() {
    if (disposed) return;
    disposed = true;
    resize.disconnect();
    mutations.disconnect();
    win.cancelAnimationFrame(frame);
    for (const event of events) host.removeEventListener(event,schedule,true);
    for (const item of plates) item.dispose();
    for (const node of seen) node.removeAttribute("data-ui-joined");
    host.removeAttribute("data-ui-glass-container");
    host.removeAttribute("data-ui-merged");
  }};
}
