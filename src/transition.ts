/** Serializable values for data-transition and AnimationOptions.transition. */
export type Transition = "identity" | "opacity" | "scale" | `move-${TransitionEdge}`;
export type TransitionEdge = "top" | "bottom" | "leading" | "trailing";
export const Transition = {
  identity: "identity",
  opacity: "opacity",
  scale: "scale",
  move(edge: TransitionEdge): Transition { return `move-${edge}`; },
} as const;

export type Box = { left: number; top: number; width: number; height: number };
export const still: Box = { left: 0, top: 0, width: 0, height: 0 };

export function displacement(kind: Transition, rect: Box, rtl: boolean): Box {
  switch (kind) {
    case "move-top": return { ...still, top: -rect.height };
    case "move-bottom": return { ...still, top: rect.height };
    case "move-leading":
    case "move-trailing": return { ...still, left: (kind === "move-leading") === rtl ? rect.width : -rect.width };
    case "scale": return {
      left: rect.width * .075, top: rect.height * .075,
      width: -rect.width * .15, height: -rect.height * .15,
    };
    default: return still;
  }
}

export const renderer = '[data-view="GlassSurface"],[data-view="ArtworkBackdrop"],[data-view="ArtworkEdge"],[data-view="BackgroundExtension"]';

export function appearance(view: HTMLElement) {
  const win = view.ownerDocument.defaultView;
  const css = win?.getComputedStyle?.(view);
  const glass = view.dataset.glass && view.querySelector(':scope > [data-view="GlassSurface"]');
  const tree = view.getRootNode?.();
  return {
    opacity: Number(css?.opacity ?? 1), rtl: css?.direction === "rtl",
    // Removing view markers must not turn a horizontal stack into a column
    // or a styled control into the browser's default button.
    paint: css && {
      font: css.font, color: css.color, direction: css.direction, display: css.display,
      flexDirection: css.flexDirection, alignItems: css.alignItems, justifyContent: css.justifyContent,
      gap: css.gap, padding: css.padding, border: css.border, borderRadius: css.borderRadius,
      backgroundColor: glass ? win!.getComputedStyle(glass).backgroundColor : css.backgroundColor,
      boxShadow: css.boxShadow,
    },
    // A body overlay would sit behind the top layer of a modal dialog.
    host: view.closest?.("dialog[open]") ?? (tree && "host" in tree ? tree as ShadowRoot : view.ownerDocument.body),
  };
}

// Never put a removed live element back in the tree. Import only actual
// departures, into an inert template document, before touching the live DOM.
// This keeps custom elements, autofocus, form controls and renderers from
// starting a second lifecycle. The copy retains ordinary CSS class styling.
export function outgoingLayer(view: HTMLElement, rect: Box, style: ReturnType<typeof appearance>) {
  const doc = view.ownerDocument;
  if (!style.host?.isConnected || !doc.createElement || view.localName.includes("-")) return;
  const inertDoc = doc.createElement("template").content.ownerDocument;
  const copy = inertDoc.importNode(view, true);
  const unsafe = "iframe,object,embed,script,style,link,base,meta,audio,video,source,canvas,[is]," + renderer;
  if (copy.matches(unsafe)) return;
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    if (node.localName.includes("-") || node.matches(unsafe)) { node.remove(); continue; }
    for (const name of node.getAttributeNames()) {
      if (/^(?:id|name|form|autofocus|tabindex|accesskey|for)$|^(?:on|data-)/i.test(name)) {
        node.removeAttribute(name);
      }
    }
  }
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("data-ui-transition-outgoing", "");
  Object.assign(copy.style, style.paint, {
    position: "fixed", inset: "auto", margin: "0", boxSizing: "border-box",
    left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px",
    pointerEvents: "none", userSelect: "none", zIndex: "2147483647", transition: "none", animation: "none",
  });
  return copy;
}
