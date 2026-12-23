import { attachNavigationStack, type NavigationStack } from "./navigation.js";

export const navigationPageStyle = {
  position: "absolute", inset: "0", isolation: "isolate", overflow: "auto",
  background: "var(--ui-surface, Canvas)",
} as const;

export interface NavigationPages<Content> {
  mount(host: HTMLElement, root: HTMLElement): () => void;
  push(content: Content, source: HTMLButtonElement, zoom: boolean): void;
  dismiss(): Promise<void>;
}

/** The engine owns page wrappers. Frameworks own their contents until the
 * wrapper leaves the DOM, including during interrupted and gesture pops. */
export function createNavigationPages<Content>(
  render: (node: HTMLDivElement, content: Content) => () => void,
): NavigationPages<Content> {
  let stack: NavigationStack | undefined;
  const releases = new Map<Node, () => void>();
  return {
    mount(host, root) {
      stack = attachNavigationStack(host, root);
      const observer = new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.removedNodes) {
            releases.get(node)?.();
            releases.delete(node);
          }
        }
      });
      observer.observe(host, { childList: true });
      return () => {
        observer.disconnect();
        stack?.dispose();
        stack = undefined;
        for (const release of releases.values()) release();
        releases.clear();
      };
    },
    push(content, source, zoom) {
      if (!stack) return;
      const node = source.ownerDocument.createElement("div");
      node.dataset.navigationPage = "";
      node.tabIndex = -1;
      Object.assign(node.style, navigationPageStyle);
      // Pointer activation doesn't focus a button on every platform.
      source.focus({ preventScroll: true });
      void stack.push(node, zoom ? { source, focus: node } : { focus: node });
      releases.set(node, render(node, content));
    },
    dismiss: () => stack?.pop() ?? Promise.resolve(),
  };
}
