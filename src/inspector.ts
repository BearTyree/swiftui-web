import { observeCover } from "./presentation-progress.js";

export interface InspectorOptions {
  /** Buttons that toggle the inspector. Give the dialog an id for aria-controls. */
  readonly triggers?: Iterable<HTMLElement>;
  readonly closeButton?: HTMLElement;
  /** Keep the docked inspector interactive inside this modal while it is open. */
  readonly owner?: HTMLDialogElement;
  /** Container whose CSS reserves a column. Defaults to the document body. */
  readonly host?: HTMLElement;
  /** Present only while docked. Defaults to "inspector-open". */
  readonly hostClass?: string;
  /** When this media query matches use native modal presentation. */
  readonly compactQuery?: string;
  /** Used if the original trigger disappears during a layout change. */
  readonly fallbackFocus?: HTMLElement;
  /** Populate content before the dialog receives focus. */
  readonly onPresent?: () => void;
  readonly onDismiss?: () => void;
}

export interface InspectorBinding {
  readonly isPresented: boolean;
  readonly isCompact: boolean;
  present(): void;
  dismiss(): void;
  dispose(): void;
}

/**
 * Bind a closed, mounted dialog to a responsive inspector. In wide layouts
 * use the host class in CSS to reserve space for the nonmodal dialog. At
 * compact widths style it as a full page. The same DOM and scroll state
 * survive changes of presentation, including a transition into an owner
 * dialog. Dispose before unmounting either dialog.
 */
export function attachInspector(
  dialog: HTMLDialogElement,
  { triggers = [], closeButton, owner, host = dialog.ownerDocument.body,
    hostClass = "inspector-open", compactQuery = "(max-width:760px)",
    fallbackFocus, onPresent, onDismiss }: InspectorOptions = {},
): InspectorBinding {
  const doc = dialog.ownerDocument, view = doc.defaultView;
  const home = dialog.parentNode, next = dialog.nextSibling;
  if (!view || !home || !dialog.isConnected || dialog.open || (owner && dialog.contains(owner))) {
    throw new TypeError("An inspector requires a closed, mounted dialog separate from its owner");
  }
  const compact = view.matchMedia(compactQuery);
  const hadClass = host.classList.contains(hostClass);
  const split = home instanceof view.HTMLElement && home.dataset.view === "NavigationSplitView" ? home : undefined;
  const hadColumn = split?.hasAttribute("data-ui-inspecting") ?? false;
  const hadOwnerColumn = owner?.hasAttribute("data-ui-inspecting") ?? false;
  const buttons = Array.from(new Set(triggers), button => ({
    button, expanded: button.getAttribute("aria-expanded"), controls: button.getAttribute("aria-controls"),
  }));
  let disposed = false, active = false, revision = 0, inOwner = true;
  let opener: Element | null;

  function place() {
    const nested = !disposed && owner?.open && inOwner && !compact.matches &&
      (active || dialog.parentNode === owner);
    const parent = nested ? owner : home!;
    if (parent === dialog.parentNode) return;
    // Transfer the same scrollable view under the cover. This is a change
    // of coordinate system, so it must not trigger a second entrance.
    const transferring = dialog.open;
    const offsets = transferring ? [dialog,...dialog.querySelectorAll<HTMLElement>("*")]
      .filter(node => node.scrollTop || node.scrollLeft)
      .map(node => ({node,top:node.scrollTop,left:node.scrollLeft})) : [];
    if (transferring) dialog.setAttribute("data-ui-transferring","");
    parent.insertBefore(dialog, !nested && next?.parentNode === home ? next : null);
    if (transferring) {
      void view!.getComputedStyle(dialog).translate;
      for (const {node,top,left} of offsets) node.scrollTo({top,left,behavior:"instant"});
      dialog.removeAttribute("data-ui-transferring");
    }
  }
  function setOwnerProgress(progress:number) {
    if (!owner || disposed) return;
    // Hand off while the owner still covers the underlying column. Fade
    // the inner content independently of the inspector's own transition.
    const next = progress > .68;
    if (next !== inOwner) { inOwner = next; place(); }
    const blending = next && progress < 1 && dialog.parentNode === owner;
    dialog.toggleAttribute("data-ui-handoff",blending);
    if (blending) {
      dialog.style.setProperty("--ui-inspector-visibility", String((progress - .68) / .32));
    } else dialog.style.removeProperty("--ui-inspector-visibility");
  }
  function sync() {
    place();
    const docked = active && !compact.matches;
    host.classList.toggle(hostClass,docked);
    split?.toggleAttribute("data-ui-inspecting",docked);
    owner?.toggleAttribute("data-ui-inspecting",docked);
    for (const {button} of buttons) button.setAttribute("aria-expanded", String(active));
  }
  function show() {
    sync();
    if (!dialog.open) {
      if (compact.matches) dialog.showModal();
      else dialog.show();
    }
    dialog.removeAttribute("data-ui-dismissing");
    closeButton?.focus({preventScroll:true});
  }
  function present(trigger = doc.activeElement) {
    if (disposed || active) return;
    ++revision;
    opener = trigger;
    onPresent?.();
    active = true;
    show();
  }
  function finishDismiss() {
    if (dialog.open) dialog.close();
    dialog.removeAttribute("data-ui-dismissing");
    const targets = [opener, ...buttons.map(({button}) => button), fallbackFocus];
    for (const target of targets) {
      if (!target || target === doc.body || !("focus" in target) ||
          (owner?.open && !owner.contains(target)) || !target.getClientRects().length) continue;
      (target as HTMLElement).focus({preventScroll:true});
      break;
    }
    opener = null;
    onDismiss?.();
  }
  function dismiss() {
    if (!active) return;
    active = false;
    const token = ++revision;
    if (dialog.open) dialog.setAttribute("data-ui-dismissing","");
    sync();
    // Keep the native dialog in its current layer until its own exit
    // completes. WebKit and Gecko can remove it immediately on close().
    const effects = !disposed && dialog.open ? dialog.getAnimations().filter(effect =>
      "transitionProperty" in effect && (effect.transitionProperty === "opacity" ||
        effect.transitionProperty === "translate")) : [];
    if (!effects.length) return finishDismiss();
    void Promise.allSettled(effects.map(effect => effect.finished)).then(() => {
      if (revision === token && !active) finishDismiss();
    });
  }
  function resize() {
    if (!dialog.open) return;
    if (!active) { ++revision; finishDismiss(); return; }
    // Switching between show and showModal requires closing first. Ignore
    // the deferred native close event if the dialog has already reopened.
    dialog.close();
    show();
  }
  function closed() { if (!dialog.open) dismiss(); }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !dialog.open || event.defaultPrevented) return;
    const modal = event.composedPath().find(node => node instanceof view!.Element && node.matches(":modal"));
    if (modal && modal !== owner && modal !== dialog) return;
    event.preventDefault();
    dismiss();
  }
  function toggle(event: Event) {
    if (active) dismiss();
    else present(event.currentTarget as HTMLElement);
  }

  const observer = new view.MutationObserver(place);
  const stopObserving = owner && observeCover(owner,setOwnerProgress);
  if (owner) observer.observe(owner, {attributes:true, attributeFilter:["open"]});
  compact.addEventListener("change", resize);
  doc.addEventListener("keydown", escape);
  dialog.addEventListener("close", closed);
  closeButton?.addEventListener("click", dismiss);
  for (const {button} of buttons) {
    button.addEventListener("click", toggle);
    if (dialog.id) button.setAttribute("aria-controls",dialog.id);
  }
  sync();

  function dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    stopObserving?.();
    compact.removeEventListener("change", resize);
    doc.removeEventListener("keydown", escape);
    dialog.removeEventListener("close", closed);
    closeButton?.removeEventListener("click", dismiss);
    ++revision;
    if (active) dismiss();
    else if (dialog.open) finishDismiss();
    dialog.style.removeProperty("--ui-inspector-visibility");
    dialog.removeAttribute("data-ui-handoff");
    place();
    split?.toggleAttribute("data-ui-inspecting",hadColumn);
    owner?.toggleAttribute("data-ui-inspecting",hadOwnerColumn);
    host.classList.toggle(hostClass,hadClass);
    for (const {button,expanded,controls} of buttons) {
      button.removeEventListener("click", toggle);
      if (expanded === null) button.removeAttribute("aria-expanded");
      else button.setAttribute("aria-expanded",expanded);
      if (controls === null) button.removeAttribute("aria-controls");
      else button.setAttribute("aria-controls",controls);
    }
  }
  return {
    get isPresented() { return active; },
    get isCompact() { return compact.matches; },
    present: () => present(), dismiss, dispose,
  };
}
