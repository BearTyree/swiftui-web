import { acquireStackStyles } from "./stacks.js";

type Key = string | number;
type Alignment = "nearest" | "start" | "center" | "end";

export interface LazyVStackOptions<T, K extends Key = Key> {
  readonly items: readonly T[];
  /** Unique, stable identity. Evaluated for every item, including offscreen items. */
  readonly key: (item: T) => K;
  /** Called only when entering the rendered window. Return a fresh node each time. */
  readonly renderRow: (item: T) => HTMLElement | { element: HTMLElement; dispose(): void };
  /** Height excluding spacing until measured, in CSS pixels. Defaults to 44. */
  readonly estimatedRowHeight?: number | undefined;
  /** Gap in CSS pixels. Defaults to 8. */
  readonly spacing?: number | undefined;
  /** Extra rows on each side of the viewport. Defaults to 3. */
  readonly overscan?: number | undefined;
}

export interface LazyVStackBinding<T, K extends Key = Key> {
  /** Keep unchanged items by key and Object.is identity. Replace changed values. */
  setItems(items: readonly T[]): void;
  /** Returns false if the key is missing or the viewport has no height. */
  scrollTo(key: K, align?: Alignment): boolean;
  /** Reveal the row and focus its first control, falling back to the row itself. */
  focus(key: K): boolean;
  dispose(): void;
}

interface Row<T, K> {
  item: T;
  key: K;
  index: number;
  height: number;
}

// A Fenwick tree stores sums of row heights plus gaps. Build in one pass,
// then seek by offset or change a measurement in O(log n), even on deep jumps.
class RowIndex<T, K extends Key> {
  readonly rows: Row<T, K>[] = [];
  readonly byKey = new Map<K, Row<T, K>>();
  readonly sums: Float64Array;

  constructor(items: readonly T[], key: (item: T) => K, estimate: number,
              readonly spacing: number, previous?: RowIndex<T, K>) {
    this.sums = new Float64Array(items.length + 1);
    for (const [index, item] of items.entries()) {
      const id = key(item);
      if (typeof id !== "string" && !Number.isFinite(id)) throw new TypeError("Invalid row key");
      if (this.byKey.has(id)) throw new RangeError("Duplicate row key " + id);
      const old = previous?.byKey.get(id);
      const height = old && Object.is(old.item, item) ? old.height : estimate;
      const row = { key: id, item, index, height };
      this.rows.push(row);
      this.byKey.set(id, row);
      const i = index + 1, parent = i + (i & -i);
      this.sums[i]! += height + spacing;
      if (parent < this.sums.length) this.sums[parent]! += this.sums[i]!;
    }
  }

  measure(row: Row<T, K>, height: number) {
    // An empty portal can receive its framework contents on a later commit.
    if (!(height > 0) || height === row.height) return false;
    for (let i = row.index + 1; i < this.sums.length; i += i & -i) {
      this.sums[i]! += height - row.height;
    }
    row.height = height;
    return true;
  }

  offset(index: number) {
    let y = 0;
    for (let i = index; i > 0; i -= i & -i) y += this.sums[i]!;
    return y;
  }

  get height() { return Math.max(0, this.offset(this.rows.length) - this.spacing); }

  at(y: number) {
    let index = 0;
    for (let bit = 2 ** Math.floor(Math.log2(this.rows.length)); bit >= 1; bit /= 2) {
      const next = index + bit;
      if (next < this.rows.length && this.sums[next]! <= y) {
        index = next;
        y -= this.sums[next]!;
      }
    }
    return index;
  }
}

interface LiveRow<T, K> {
  row: Row<T, K>;
  box: HTMLElement;
  waiting: boolean;
  dispose?: () => void;
}

/**
 * Attach to an empty, height-constrained scroll view. The binding owns its
 * contents. Under mountView the existing view observer runs row modifiers.
 * Framework callers can mount into each returned element and supply cleanup.
 */
export function attachLazyVStack<T, K extends Key = Key>(
  viewport: HTMLElement, { items, key, renderRow, estimatedRowHeight = 44, spacing = 8, overscan = 3 }: LazyVStackOptions<T, K>,
): LazyVStackBinding<T, K> {
  if (!Number.isFinite(estimatedRowHeight) || estimatedRowHeight <= 0) throw new RangeError("Invalid estimatedRowHeight");
  if (!Number.isFinite(spacing) || spacing < 0) throw new RangeError("Invalid spacing");
  if (!Number.isSafeInteger(overscan) || overscan < 0) throw new RangeError("Invalid overscan");
  if (viewport.childElementCount || viewport.textContent?.trim()) throw new TypeError("Expected an empty viewport");

  let index = new RowIndex(items, key, estimatedRowHeight, spacing);
  const doc = viewport.ownerDocument, win = doc.defaultView!;
  const list = doc.createElement("div");
  list.setAttribute("role", "list");
  list.dataset.uiLazyStack = "";
  list.style.cssText = "position:relative;overflow-anchor:none;flex:none";
  const live = new Map<K, LiveRow<T, K>>();
  const oldOverflow = viewport.style.overflowY, priority = viewport.style.getPropertyPriority("overflow-y");
  const addTabStop = !viewport.hasAttribute("tabindex");
  // Absolutely positioned rows give a centered stack no intrinsic width.
  // A low-specificity default keeps author widths and media queries intact.
  const releaseStyles = acquireStackStyles(viewport);
  const markViewport = !viewport.hasAttribute("data-ui-lazy-viewport");
  if (markViewport) viewport.setAttribute("data-ui-lazy-viewport","");
  if (addTabStop) viewport.tabIndex = 0;
  viewport.style.overflowY = "auto";
  viewport.append(list);
  let disposed = false;
  let frame: number | undefined;
  const dirty = new Set<Element>();
  let pending: { target: Row<T, K>; align: Alignment; top: number } | undefined;
  const observer = new win.ResizeObserver(changes => {
    for (const change of changes) dirty.add(change.target);
    schedule();
  });

  function schedule() {
    if (disposed || frame !== undefined) return;
    frame = win.requestAnimationFrame(() => {
      frame = undefined;
      const top = viewport.scrollTop;
      // Portals can commit after scrollTo. Refine the estimate when they
      // arrive, unless a user scroll has already superseded the request.
      const request = pending?.top === top ? pending : undefined;
      layout(top, request?.target, request?.align);
    });
  }

  function mount(row: Row<T, K>) {
    const box = doc.createElement("div");
    box.style.cssText = "position:absolute;inset-inline:0;display:flow-root";
    box.setAttribute("role", "listitem");
    box.tabIndex = -1;
    const result = renderRow(row.item);
    const entry: LiveRow<T, K> = { row, box, waiting: true };
    if (result instanceof win.HTMLElement) box.append(result);
    else {
      box.append(result.element);
      entry.dispose = () => result.dispose();
    }
    live.set(row.key, entry);
    dirty.add(box);
    observer.observe(box);
    return entry;
  }

  function unmount(entry: LiveRow<T, K>) {
    live.delete(entry.row.key);
    dirty.delete(entry.box);
    observer.unobserve(entry.box);
    entry.box.remove();
    entry.dispose?.();
  }

  function focused() {
    const active = (viewport.getRootNode() as Document | ShadowRoot).activeElement;
    if (active && active !== viewport) {
      for (const entry of live.values()) if (entry.box.contains(active)) return entry;
    }
  }

  function reconcile(start: number, end: number) {
    const current = focused();
    const pin = current && index.byKey.get(current.row.key);
    for (const entry of live.values()) {
      const row = index.byKey.get(entry.row.key);
      if (!row || !Object.is(entry.row.item, row.item) ||
          (row !== pin && (row.index < start || row.index >= end))) unmount(entry);
    }
    const rows = index.rows.slice(start, end);
    if (pin && pin.index < start) rows.unshift(pin);
    if (pin && pin.index >= end) rows.push(pin);

    // Insert around the focused node. Even a same-parent insertBefore of
    // that node would blur a live input in browsers without moveBefore.
    let next: HTMLElement | null = null;
    const entries = rows.map(row => live.get(row.key) ?? mount(row));
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]!, entry = entries[i]!;
      const { box } = entry;
      if (entry.row !== row || !box.parentNode) {
        box.setAttribute("aria-posinset", String(row.index + 1));
        box.setAttribute("aria-setsize", String(index.rows.length));
        entry.row = row;
      }
      if (entry !== current && (!box.parentNode || box.nextSibling !== next)) list.insertBefore(box, next);
      next = box;
    }
    if (current && !pin) viewport.focus({ preventScroll: true });
    if (pin && live.get(pin.key) !== current) focusRow(live.get(pin.key)!);
  }

  function aligned(row: Row<T, K>, align: Alignment, top: number, height: number) {
    const start = index.offset(row.index);
    const end = start + row.height - height;
    if (align === "start") return start;
    if (align === "end") return end;
    if (align === "center") return (start + end) / 2;
    return Math.max(Math.min(start, end), Math.min(top, Math.max(start, end)));
  }

  function layout(top: number, target?: Row<T, K>, align: Alignment = "nearest") {
    const height = viewport.clientHeight;
    const original = viewport.scrollTop;
    pending = undefined;
    // Correct estimates in batches. Limit synchronous layout passes when
    // rows are much shorter than estimated, continuing on the next frame.
    for (let pass = 0; pass < 3; pass++) {
      if (target) top = aligned(target, align, top, height);
      const bottom = Math.max(0, index.height - height);
      top = Math.max(0, Math.min(top, bottom));
      const first = index.at(top + spacing), before = index.offset(first);
      const start = Math.max(0, first - overscan);
      const last = index.at(top + height);
      const end = height ? Math.min(index.rows.length,
        last + (index.offset(last) < top + height ? 1 : 0) + overscan) : start;
      reconcile(start, end);
      let changed = false;
      if (height && dirty.size) for (const entry of live.values()) {
        const { row, box } = entry;
        if (!dirty.has(box)) continue;
        const measured = parseFloat(win.getComputedStyle(box).height);
        if (index.measure(row, measured)) changed = true;
        if (entry.waiting && measured > 0) {
          entry.waiting = false;
          if (box.matches(":focus")) focusRow(entry);
        }
      }
      dirty.clear();
      if (!changed) break;
      top = bottom > 0 && top === bottom ? index.height - height : top + index.offset(first) - before;
      if (pass === 2) schedule();
    }
    const size = index.height + "px";
    if (list.style.height !== size) list.style.height = size;
    let waiting = false;
    for (const { row, box, waiting: empty } of live.values()) {
      if (empty) waiting = true;
      const y = index.offset(row.index) + "px";
      if (box.style.top !== y) box.style.top = y;
    }
    if (Math.abs(top - original) > 0.5) viewport.scrollTo({ top, behavior: "instant" });
    if (target && waiting) pending = { target, align, top: viewport.scrollTop };
  }

  function setItems(next: readonly T[]) {
    if (disposed) return;
    const top = viewport.scrollTop, first = index.at(top + spacing);
    const anchor = index.rows[first];
    const before = index.offset(first);
    index = new RowIndex(next, key, estimatedRowHeight, spacing, index);
    const after = anchor && index.byKey.get(anchor.key);
    layout(after ? top + index.offset(after.index) - before : top);
  }

  function scrollTo(id: K, align: Alignment = "nearest") {
    const row = index.byKey.get(id);
    if (disposed || !row || !viewport.clientHeight) return false;
    layout(viewport.scrollTop, row, align);
    return true;
  }

  function focusRow({ box }: LiveRow<T, K>) {
    const control = box.querySelector<HTMLElement>(
      'button:enabled,a[href],input:enabled:not([type=hidden]),textarea:enabled,select:enabled,[tabindex="0"]');
    control?.focus({ preventScroll: true });
    if (!box.matches(":focus-within")) box.focus({ preventScroll: true });
  }

  function focus(id: K) {
    if (!scrollTo(id)) return false;
    focusRow(live.get(id)!);
    return true;
  }

  function navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const origin = event.target, current = focused();
    // Keep text editing, sliders, nested stacks and other widgets native.
    if (origin !== viewport && origin !== current?.box &&
        (!(origin instanceof win.HTMLElement) || !origin.matches("button,a[href]") ||
         origin.closest("[data-ui-lazy-stack]") !== list)) return;
    const i = current?.row.index ?? index.at(viewport.scrollTop + spacing);
    let next: number;
    switch (event.key) {
      case "ArrowUp": next = current ? i - 1 : i; break;
      case "ArrowDown": next = current ? i + 1 : i; break;
      case "Home": next = 0; break;
      case "End": next = index.rows.length - 1; break;
      default: return;
    }
    const row = index.rows[next];
    if (row && focus(row.key)) event.preventDefault();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    pending = undefined;
    dirty.clear();
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    viewport.removeEventListener("scroll", schedule);
    viewport.removeEventListener("focusout", schedule);
    viewport.removeEventListener("keydown", navigate);
    viewport.style.setProperty("overflow-y", oldOverflow, priority);
    if (markViewport) viewport.removeAttribute("data-ui-lazy-viewport");
    releaseStyles();
    if (addTabStop) viewport.removeAttribute("tabindex");
    list.remove();
    for (const entry of live.values()) unmount(entry);
    index = new RowIndex([], key, estimatedRowHeight, spacing);
  }

  observer.observe(viewport);
  viewport.addEventListener("scroll", schedule, { passive: true });
  viewport.addEventListener("focusout", schedule);
  viewport.addEventListener("keydown", navigate);
  try { layout(viewport.scrollTop); }
  catch (error) { dispose(); throw error; }
  return { setItems, scrollTo, focus, dispose };
}
