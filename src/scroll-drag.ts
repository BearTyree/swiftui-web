import { attachDragGesture } from "./pointer.js";

/** Enable mouse grab-to-scroll on an overflowing row with clickable children.
 * Touch stays native, including inertia. Give the row user-select:none and
 * disable native image dragging. Use snap alignment on children if desired.
 */
export function attachScrollDrag(element: HTMLElement) {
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
  element.addEventListener("click", click, true);
  view?.addEventListener("blur",finish);
  return () => {
    detach();
    finish();
    element.removeEventListener("click",click,true);
    view?.removeEventListener("blur",finish);
  };
}
