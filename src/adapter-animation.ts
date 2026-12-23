import { captureAnimation, type AnimationCapture, type AnimationOptions, type Transition } from "./animation.js";
import { renderer } from "./transition.js";

export interface TransitionProps {
  /** Match the view across node replacements. Omit to match by DOM identity. */
  readonly animationId?: string | number | undefined;
  /** Entrance and exit in an animated parent stack. */
  readonly transition?: Transition | undefined;
}

export interface StackAnimationProps extends TransitionProps {
  /** Animate the direct children's layout, insertions and removals after mount. */
  readonly animation?: Omit<AnimationOptions, "scope"> | false | undefined;
}

export function transitionAttributes({ animationId, transition }: TransitionProps) {
  return {
    ...(animationId == null ? {} : { "data-animation-id": animationId }),
    ...(transition == null ? {} : { "data-transition": transition }),
  };
}

// A stack can change without its component rendering, e.g. a Svelte snippet
// or a stateful React child. Observe the committed DOM batch before paint.
// Ignore press effects, corner masks and glass layers written by the library.
const decoration = "[data-ui-transition-outgoing]," + renderer;
const layoutCSS = /(?:^|;)\s*(?:display|position|order|flex[\w-]*|grid[\w-]*|[\w-]*gap|align-[\w-]+|justify-[\w-]+|[\w-]*(?:width|height|size)|(?:padding|margin|inset)[\w-]*)\s*:[^;]*/g;

function changesLayout(record: MutationRecord, host: HTMLElement) {
  const target = record.target;
  if (record.type === "characterData") {
    return target.nodeType === 3 && (target.parentNode === host || target.parentNode?.parentNode === host);
  }
  if (target !== host && target.parentNode !== host) return false;
  if (record.type === "childList") {
    return [...record.addedNodes, ...record.removedNodes].some(node =>
      node.nodeType === 3 || (node.nodeType === 1 && !(node as Element).matches(decoration)));
  }
  const element = target as Element;
  if (element.matches(decoration)) return false;
  if (record.attributeName === "style") {
    return record.oldValue?.match(layoutCSS)?.join() !== element.getAttribute("style")?.match(layoutCSS)?.join();
  }
  return record.oldValue !== element.getAttribute(record.attributeName!);
}

function observe(host: HTMLElement, options: AnimationOptions) {
  const view = host.ownerDocument.defaultView!;
  const preference = view.matchMedia?.("(prefers-reduced-motion: reduce)");
  const snapshot = () => captureAnimation(host, { ...options, scope: "children" });
  let before = snapshot();
  const playing = new Set<AnimationCapture>();
  function stop() {
    for (const capture of playing) capture.cancel();
    playing.clear();
  }
  function refresh() {
    if (options.accessibilityReduceMotion ?? preference?.matches) stop();
    before.cancel();
    before = snapshot();
  }
  const observer = new view.MutationObserver(records => {
    if (!records.some(record => changesLayout(record, host))) return;
    const capture = before;
    playing.add(capture);
    void capture.commit(options).finally(() => playing.delete(capture));
    before = snapshot();
  });
  observer.observe(host, {
    childList: true, characterData: true, subtree: true, attributeOldValue: true,
    attributeFilter: ["class", "style", "hidden", "dir", "data-animation-id", "data-transition"],
  });
  preference?.addEventListener("change", refresh);
  view.addEventListener("resize", refresh);
  return {
    host,
    update(next: AnimationOptions) {
      const reduced = options.accessibilityReduceMotion ?? preference?.matches;
      options = next;
      if (reduced !== (next.accessibilityReduceMotion ?? preference?.matches)) refresh();
    },
    dispose() {
      observer.disconnect();
      preference?.removeEventListener("change", refresh);
      view.removeEventListener("resize", refresh);
      before.cancel();
      stop();
    },
  };
}

/** Keep the previous layout across inline animation prop changes. */
export function stackAnimation() {
  let binding: ReturnType<typeof observe> | undefined;
  function dispose() {
    binding?.dispose();
    binding = undefined;
  }
  function update(host: HTMLElement | null | undefined, options: StackAnimationProps["animation"]) {
    if (!host || !options) return dispose();
    // Read all reactive properties while still in the framework's effect.
    const next = { ...options };
    if (binding?.host === host) binding.update(next);
    else {
      dispose();
      binding = observe(host, next);
    }
  }
  return { update, dispose };
}
