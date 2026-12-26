import { attachDragGesture } from "./pointer.js";

/** Enable mouse grab-to-scroll on an overflowing row with clickable children.
 * Touch stays native, including inertia. Give the row user-select:none and
 * disable native image dragging. Use snap alignment on children if desired.
 */
export function attachScrollDrag(element: HTMLElement, {verticalWheel = false}: {
  /** Map vertical wheel input to this row until it reaches either edge. */
  verticalWheel?: boolean;
} = {}) {
  const style = element.style;
  const view = element.ownerDocument.defaultView;
  let origin = 0, dragged = false;
  let previous: { value: string, priority: string } | undefined;
  function finish() {
    if (!previous) return;
    style.setProperty("scroll-snap-type",previous.value,previous.priority);
    previous = undefined;
  }
  const detach = attachDragGesture(element, {
    axis:"horizontal", minimumDistance:5, projectionTime:.13,
    shouldBegin(event) {
      dragged = false;
      if (event.pointerType !== "mouse" || event.ctrlKey || event.metaKey ||
          element.clientWidth >= element.scrollWidth) return false;
      origin = element.scrollLeft;
      return true;
    },
    onChanged({translation}) {
      if (!previous) {
        previous = {value:style.getPropertyValue("scroll-snap-type"),priority:style.getPropertyPriority("scroll-snap-type")};
        style.setProperty("scroll-snap-type","none","important");
      }
      dragged = true;
      element.scrollTo({left:origin - translation.x,behavior:"instant"});
    },
    onEnded({predictedEndTranslation}) {
      finish();
      if (!dragged) return;
      const reduce = view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      element.scrollTo({left:origin - predictedEndTranslation.x,behavior:reduce ? "instant" : "smooth"});
    },
    onCancelled:finish,
  });
  function click(event: MouseEvent) {
    if (dragged && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dragged = false;
    }
  }
  function wheel(event: WheelEvent) {
    if (!event.cancelable || event.defaultPrevented || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.altKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const computed = view?.getComputedStyle(element);
    const unit = event.deltaMode === 2 ? element.clientWidth :
      event.deltaMode === 1 ? parseFloat(computed?.lineHeight ?? "") || 16 : 1;
    const before = element.scrollLeft;
    const direction = computed?.direction === "rtl" ? -1 : 1;
    element.scrollBy({left:direction * event.deltaY * unit,behavior:"instant"});
    if (element.scrollLeft !== before) event.preventDefault();
  }
  if (verticalWheel) element.addEventListener("wheel", wheel, {passive:false});
  element.addEventListener("click", click, true);
  view?.addEventListener("blur",finish);
  return () => {
    detach();
    finish();
    element.removeEventListener("wheel",wheel);
    element.removeEventListener("click",click,true);
    view?.removeEventListener("blur",finish);
  };
}
