import { Spring } from "./spring.js";

const controls = 'button,a[href],summary,[role="button"],[role="link"],[role="tab"],' +
  '[role="switch"],[role="radio"],[role="checkbox"],[role="menuitem"]';
const track = Spring.smooth({ duration: .15 });
const release = Spring.bouncy({ duration: .29 });
const washColor = "contrast-color(currentColor)";
const channel = () => ({ value: 0, velocity: 0, target: 0 });
const clamp = (v: number) => Math.min(1, Math.max(-1, v));

/** Decorate only the shared paint layer. This keeps the image, backdrop,
 * contour and reflections registered while leaving focus, hit testing,
 * foreground content and the button's own press scale on the host. */
export function attachGlassInteraction(host: HTMLElement, interactive = host.matches(controls)) {
  const doc = host.ownerDocument;
  const view = doc.defaultView!;
  const paint = interactive && host.querySelector<HTMLElement>(':scope > [data-view="GlassSurface"]');
  if (!paint) return { dispose() {} };
  const style = paint.style;
  const wash = view.CSS.supports("color", washColor);
  const reduced = view.matchMedia("(prefers-reduced-motion:reduce),(prefers-reduced-transparency:reduce)," +
    "(prefers-contrast:more),(forced-colors:active)");
  const lifetime = new view.AbortController();
  let session: AbortController | undefined;
  let pointer: { id: number; x: number; y: number } | undefined;
  let key: string | undefined;
  let box: DOMRect;
  let frame = 0, last = 0;
  const x = channel(), y = channel(), light = channel(), pressure = channel();
  const dx = channel(), dy = channel();
  const channels = [x, y, light, pressure, dx, dy];

  function reset() {
    session?.abort();
    session = pointer = key = undefined;
    view.cancelAnimationFrame(frame);
    frame = 0;
    for (const ch of channels) ch.value = ch.velocity = ch.target = 0;
    style.removeProperty("--ui-glass-deformation");
    style.removeProperty("--ui-glass-light");
    style.removeProperty("--ui-glass-glint");
  }

  function draw(now: number) {
    frame = 0;
    const time = Math.max(0, now - last) / 1000;
    last = now;
    let moving = false;
    for (const ch of channels) {
      if (ch.value === ch.target && !ch.velocity) continue;
      const spring = ch === pressure && !ch.target ? release : track;
      const sample = spring.sample({ from: ch.value, to: ch.target, initialVelocity: ch.velocity, time });
      if (Math.abs(sample.value - ch.target) < .001 && Math.abs(sample.velocity) < .025) {
        ch.value = ch.target;
        ch.velocity = 0;
      } else {
        ch.value = sample.value;
        ch.velocity = sample.velocity;
        moving = true;
      }
    }
    if (moving) frame = view.requestAnimationFrame(draw);
    else if (!light.target && !pressure.target) return reset();

    // A contact pulls the near shoulder outwards. Bound travel in CSS
    // pixels even on a wide control, and soften the drag at its limits.
    const p = pressure.value;
    if (p) {
      const sx = 1 + p * (.96 + Math.abs(x.value) - .4 * Math.abs(y.value)) / Math.max(40, box.width);
      const sy = 1 + p * (.96 + Math.abs(y.value) - .4 * Math.abs(x.value)) / Math.max(40, box.height);
      const tx = p * (.72 * x.value + 2.6 * dx.value);
      const ty = p * (.72 * y.value + 2.6 * dy.value);
      style.setProperty("--ui-glass-deformation", `translate(${tx}px,${ty}px) scale(${sx},${sy})`);
    } else style.removeProperty("--ui-glass-deformation");

    // Keep specular light on the rim. Behind the label, tilt the tint
    // away from the current foreground color, including adaptive ink.
    const intensity = Math.min(1.2, light.value + .68 * Math.max(0, p));
    const radius = Math.min(104, Math.max(44, Math.min(box.width, box.height) * 1.4));
    const spot = (scale: number, color: string, side = 1) =>
      `radial-gradient(circle ${radius * scale}px at ${50 + side * 50 * x.value}% ${50 + side * 50 * y.value}%,` +
      `${color},transparent)`;
    const white = (alpha: number) => `rgb(255 255 255 / ${alpha * intensity})`;
    if (wash) style.setProperty("--ui-glass-light",
      spot(1.18, `color-mix(in srgb,${washColor} ${7 * intensity}%,transparent)`));
    style.setProperty("--ui-glass-glint", spot(1, white(.46)) + "," + spot(.85, white(.18), -1));
  }

  function schedule() {
    if (frame) return;
    last = view.performance.now();
    frame = view.requestAnimationFrame(draw);
  }

  function parent(node: Element) {
    return node.parentNode instanceof view.ShadowRoot ? node.parentNode.host : node.parentElement;
  }

  function disabled() {
    if (host.matches(":disabled,[disabled]")) return true;
    for (let node: Element | null = host; node; node = parent(node)) {
      if (node.matches('[inert],[aria-disabled="true"]')) return true;
    }
    return false;
  }

  // Only active controls listen outside the host. Read the hit box on
  // entry or press, never from an animation frame or scroll listener.
  function start(press: boolean) {
    if (reduced.matches || disabled()) return false;
    if (press || !session) box = host.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    if (session) return true;
    session = new view.AbortController();
    const options = { signal: session.signal, passive: true };
    const capture = { ...options, capture: true };
    reduced.addEventListener("change", () => { if (reduced.matches) reset(); }, options);
    view.addEventListener("blur", reset, options);
    view.addEventListener("resize", reset, options);
    host.addEventListener("blur", reset, options);
    doc.addEventListener("visibilitychange", reset, options);
    doc.addEventListener("scroll", reset, capture);
    const root = host.getRootNode();
    if (root instanceof view.ShadowRoot) root.addEventListener("scroll", reset, capture);
    doc.addEventListener("pointermove", drag, capture);
    doc.addEventListener("pointerup", end, capture);
    doc.addEventListener("pointercancel", end, capture);
    host.addEventListener("lostpointercapture", end, options);
    doc.addEventListener("keyup", e => { if (e.key === key) finish(false); }, capture);
    const observer = new view.MutationObserver(() => { if (disabled()) reset(); });
    for (let node: Element | null = host; node; node = parent(node)) {
      observer.observe(node, { attributeFilter: ["disabled", "inert", "aria-disabled"] });
    }
    session.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    return true;
  }

  function locate(event: PointerEvent) {
    x.target = clamp(2 * (event.clientX - box.left) / box.width - 1);
    y.target = clamp(2 * (event.clientY - box.top) / box.height - 1);
    if (!light.value && !pressure.value) {
      x.value = x.target;
      y.value = y.target;
    }
    light.target = .32;
    schedule();
  }

  function hover(event: PointerEvent) {
    if (pointer || key || !event.isPrimary || event.buttons || event.pointerType === "touch") return;
    if (session || start(false)) locate(event);
  }

  function drag(event: PointerEvent) {
    if (event.pointerId !== pointer?.id) return;
    // A mouse can leave the window and release outside the document.
    if (event.type === "pointermove" && event.pointerType === "mouse" && !(event.buttons & 1)) return reset();
    dx.target = Math.tanh((event.clientX - pointer.x) / 32);
    dy.target = Math.tanh((event.clientY - pointer.y) / 32);
    pressure.target = event.pointerType === "pen" && event.pressure > 0 ? .65 + .7 * event.pressure : 1;
    locate(event);
  }

  function finish(hovering: boolean) {
    // Give a tap that ended before its first frame a small impulse.
    if (pressure.target && pressure.value === 0) pressure.velocity = 30 * pressure.target;
    pointer = key = undefined;
    dx.target = dy.target = pressure.target = 0;
    light.target = hovering ? .32 : 0;
    schedule();
  }

  function end(event: PointerEvent) {
    if (event.pointerId !== pointer?.id) return;
    if (event.type !== "pointerup") return reset();
    finish(event.pointerType === "mouse" && event.composedPath().includes(host));
  }

  const options = { signal: lifetime.signal, passive: true };
  host.addEventListener("pointerenter", hover, options);
  host.addEventListener("pointermove", hover, options);
  host.addEventListener("pointerleave", e => {
    if (session && !pointer && !key && e.isPrimary && e.pointerType !== "touch") finish(false);
  }, options);
  host.addEventListener("pointerdown", e => {
    if (pointer || key || e.defaultPrevented || !e.isPrimary || e.button !== 0 || e.ctrlKey || !start(true)) return;
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    drag(e);
  }, options);
  host.addEventListener("keydown", e => {
    if (pointer || key || e.defaultPrevented || e.target !== host || e.repeat || e.isComposing ||
        e.ctrlKey || e.metaKey || e.altKey || (e.key !== "Enter" && e.key !== " ") ||
        (e.key === " " && host.matches('a[href],[role="link"]')) || !start(true)) return;
    key = e.key;
    x.target = y.target = 0;
    light.target = .32;
    pressure.target = 1;
    schedule();
  }, options);
  return { dispose() { lifetime.abort(); reset(); } };
}
