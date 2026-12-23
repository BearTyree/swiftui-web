import { attachMotion } from "./motion.js";
import { Spring } from "./spring.js";

export interface TabItem {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
}
export interface TabViewOptions {
  readonly tabs: readonly TabItem[];
  readonly initialSelection?: number;
  /** Optional one-button-wide highlight placed under the first button. */
  readonly indicator?: HTMLElement;
  /** Fires at selection time, including repeated presses on the selected item. */
  readonly onSelect?: (index: number, repeated: boolean) => void;
}
export interface TabView {
  readonly selection: number;
  select(index: number): void;
  dispose(): void;
}

/**
 * Native navigation buttons and overlapping, opaque view panels in DOM order.
 * Crossfade only the uppermost panel so the background never flashes through.
 * Hidden panels stay mounted, preserving scroll positions and form values.
 */
export function attachTabView(options: TabViewOptions): TabView {
  const tabs = [...options.tabs];
  let selection = options.initialSelection ?? 0;
  function check(index: number) {
    if (!Number.isInteger(index) || !tabs[index]) throw new RangeError("Unknown tab index");
  }
  check(selection);
  if (new Set(tabs.map(t => t.panel)).size !== tabs.length ||
      new Set(tabs.map(t => t.button)).size !== tabs.length) {
    throw new TypeError("Each tab must have its own panel and button");
  }
  const bar = options.indicator;
  const dir = bar?.ownerDocument.defaultView?.getComputedStyle(bar).direction === "rtl" ? -1 : 1;
  const marker = bar && attachMotion(bar, {
    property: "translateXPercent", initialValue: 100 * dir * selection,
    spring: Spring.snappy({ duration: 0.29 }),
  });
  const fade = Spring.smooth({ duration: 0.17 });
  let disposed = false;
  let revision = 0;
  function activate(tab: TabItem, active: boolean) {
    tab.panel.inert = !active;
    if (active) tab.button.setAttribute("aria-current", "page");
    else tab.button.removeAttribute("aria-current");
  }
  const items = tabs.map((tab, i) => {
    const { panel, button } = tab;
    const { hidden, inert } = panel;
    const current = button.getAttribute("aria-current");
    const click = () => select(i);
    button.addEventListener("click", click);
    activate(tab, i === selection);
    panel.hidden = i !== selection;
    const alpha = attachMotion(panel, { property: "opacity", initialValue: i === selection ? 1 : 0, spring: fade });
    return {
      panel, alpha,
      restore() {
        button.removeEventListener("click", click);
        if (current === null) button.removeAttribute("aria-current");
        else button.setAttribute("aria-current", current);
        alpha.dispose();
        panel.hidden = hidden;
        panel.inert = inert;
      },
    };
  });

  function select(index: number) {
    if (disposed) return;
    check(index);
    if (selection === index) {
      options.onSelect?.(index, true);
      return;
    }
    const run = ++revision;
    const old = selection;
    selection = index;
    void marker?.animate(dir * index * 100);
    const upper = Math.max(old, index);
    items.forEach(({ panel, alpha }, i) => {
      activate(tabs[i]!, i === index);
      panel.hidden = i !== old && i !== index;
      if (i !== upper) alpha.set(panel.hidden ? 0 : 1);
    });
    void items[upper]!.alpha.animate(upper === index ? 1 : 0).then(() => {
      if (run !== revision) return;
      items[old]!.panel.hidden = true;
      items[old]!.alpha.set(0);
    });
    options.onSelect?.(index, false);
  }

  return {
    get selection() { return selection; },
    select,
    dispose() {
      if (disposed) return;
      disposed = true;
      ++revision;
      marker?.dispose();
      items.forEach(item => item.restore());
    },
  };
}
