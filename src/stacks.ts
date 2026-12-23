export type StackKind = "VStack" | "HStack" | "LazyVStack" | "ZStack" | "Grid" | "Spacer";

// Logical start/end follow the inherited writing direction. A linear stack
// uses only the cross axis. A grid or overlay can align on both axes.
const alignments = {
  center: ["center", "center"], stretch: ["stretch", "stretch"],
  leading: ["start", "center"], trailing: ["end", "center"],
  top: ["center", "start"], bottom: ["center", "end"],
  topLeading: ["start", "start"], topTrailing: ["end", "start"],
  bottomLeading: ["start", "end"], bottomTrailing: ["end", "end"],
  firstTextBaseline: ["center", "first baseline"], lastTextBaseline: ["center", "last baseline"],
} as const;
export type StackAlignment = keyof typeof alignments;
export interface StackOptions {
  /** Center by default, except for Grid which stretches to fill each cell. */
  readonly alignment?: StackAlignment | undefined;
  /** Space between children in CSS pixels. Defaults to 8. */
  readonly spacing?: number | undefined;
  /** Equal-width columns for Grid. Defaults to 2. */
  readonly columns?: number | undefined;
  /** Minimum length along the parent stack's axis, for Spacer. Defaults to 0. */
  readonly minLength?: number | undefined;
  /** Initial block size for an unmeasured offscreen LazyVStack row. Defaults to 44. */
  readonly estimatedRowHeight?: number | undefined;
}

function length(value: number, name: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(name + " must be finite and nonnegative");
  return value;
}

function alignment(value: StackAlignment = "center") {
  if (!Object.hasOwn(alignments, value)) throw new RangeError("Unknown stack alignment");
  return alignments[value];
}

/**
 * Include once per document or shadow root when rendering stackStyle directly.
 * Put data-stack={kind} on each host. Use elements for individual layers/rows.
 * Lazy rows stay mounted and searchable. The browser can skip offscreen layout
 * and painting and reuse a measured row height on the next scroll.
 */
export const stackCSS = `
:where([data-stack="ZStack"] > *) { grid-area: 1 / 1; }
:where([data-stack="Grid"] > *) { min-inline-size: 0; }
:where([data-ui-lazy-viewport]) { inline-size:100%; min-inline-size:0; box-sizing:border-box }
:where([data-stack="LazyVStack"] > :not([data-ui-lazy-stack])) {
  content-visibility: auto;
  contain-intrinsic-block-size: auto var(--ui-row-height, 44px);
}`.trim();

type AlignmentAxes = (typeof alignments)[StackAlignment];

export interface StackStyle {
  readonly display?: "grid" | "flex";
  readonly alignItems?: AlignmentAxes[number];
  readonly justifyItems?: AlignmentAxes[0];
  readonly flexDirection?: "row" | "column";
  readonly flexGrow?: "1";
  readonly flexShrink?: "0";
  readonly flexBasis?: string;
  readonly gap?: string;
  readonly gridTemplateColumns?: string;
  readonly gridTemplateRows?: string;
  readonly minInlineSize: "0";
  readonly minBlockSize?: "0";
  readonly pointerEvents?: "none";
  readonly "--ui-row-height"?: string;
}

/** Pure style object suitable for SSR and object-style framework bindings. */
export function stackStyle(kind: StackKind, options: StackOptions = {}): StackStyle {
  const [inline, block] = alignment(options.alignment ?? (kind === "Grid" ? "stretch" : "center"));
  const gap = length(options.spacing ?? 8, "spacing") + "px";
  switch (kind) {
    case "Spacer":
      return {
        flexGrow: "1", flexShrink: "0", flexBasis: length(options.minLength ?? 0, "minLength") + "px",
        minInlineSize: "0", minBlockSize: "0", pointerEvents: "none",
      } as const;
    case "VStack":
    case "LazyVStack":
    case "HStack": {
      const row = kind === "HStack";
      return {
        display: "flex", flexDirection: row ? "row" : "column", gap, alignItems: row ? block : inline,
        minInlineSize: "0",
        ...(kind === "LazyVStack"
          ? { "--ui-row-height": length(options.estimatedRowHeight ?? 44, "estimatedRowHeight") + "px" }
          : {}),
      } as const;
    }
    case "ZStack":
      return {
        display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gridTemplateRows: "minmax(0, 1fr)",
        alignItems: block, justifyItems: inline, minInlineSize: "0",
      } as const;
    case "Grid": {
      const count = options.columns ?? 2;
      if (!Number.isSafeInteger(count) || count < 1) throw new RangeError("columns must be a positive integer");
      return {
        display: "grid", gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`, gap,
        alignItems: block, justifyItems: inline, minInlineSize: "0",
      } as const;
    }
    default: throw new RangeError("Unknown stack kind");
  }
}

function declarations(kind: StackKind, options?: StackOptions) {
  return Object.entries(stackStyle(kind, options)).map(([key, value]) =>
    [key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value] as const);
}

/** Equivalent CSS text for rendering into a style attribute. */
export function stackStyleText(kind: StackKind, options?: StackOptions): string {
  return declarations(kind, options).map(([key, value]) => key + ":" + value).join(";");
}

const stylesheets = new WeakMap<Node, { sheet: HTMLStyleElement, users: number }>();

// A single child rule handles subsequent insertions and removals without
// mutating each child or requiring a MutationObserver.
export function acquireStackStyles(element: HTMLElement) {
  const root = element.getRootNode();
  const doc = element.ownerDocument;
  const scope = "host" in root && root.nodeType === 11 ? root as ShadowRoot : doc.head;
  let entry = stylesheets.get(scope);
  if (!entry) {
    const sheet = doc.createElement("style");
    sheet.textContent = stackCSS;
    scope.appendChild(sheet);
    entry = { sheet, users: 0 };
    stylesheets.set(scope, entry);
  }
  entry.users++;
  return () => {
    if (--entry.users === 0) {
      entry.sheet.remove();
      stylesheets.delete(scope);
    }
  };
}

/** Attach to a vanilla DOM host. Dispose before changing kind or moving across shadow roots. */
export function attachStack(element: HTMLElement, kind: StackKind, options?: StackOptions): () => void {
  // A lone row-gap or differing longhand priorities cannot round-trip through
  // CSSStyleDeclaration.getPropertyValue("gap").
  const values = declarations(kind, options).flatMap(([key, value]) =>
    key === "gap" ? [["row-gap", value], ["column-gap", value]] as const : [[key, value]] as const);
  const { style } = element;
  const previous = values.map(([key]) => [key, style.getPropertyValue(key), style.getPropertyPriority(key)] as const);
  const oldKind = element.getAttribute("data-stack");
  const release = kind === "ZStack" || kind === "LazyVStack" || kind === "Grid" ? acquireStackStyles(element) : undefined;
  element.setAttribute("data-stack", kind);
  for (const [key, value] of values) style.setProperty(key, value);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    release?.();
    if (oldKind === null) element.removeAttribute("data-stack");
    else element.setAttribute("data-stack", oldKind);
    for (const [key, value, priority] of previous) style.setProperty(key, value, priority);
  };
}

export interface StackSize {
  readonly width: number;
  readonly height: number;
}

type Proposal = { readonly width?: number | undefined, readonly height?: number | undefined };

/** Each axis can independently ask for the ideal (undefined), minimum (0), or maximum (Infinity) size. */
export class ProposedViewSize {
  static readonly unspecified = Object.freeze(new ProposedViewSize());
  static readonly zero = Object.freeze(new ProposedViewSize({ width: 0, height: 0 }));
  static readonly infinity = Object.freeze(new ProposedViewSize({ width: Infinity, height: Infinity }));
  readonly width: number | undefined;
  readonly height: number | undefined;

  constructor({ width, height }: Proposal = {}) {
    if (width !== undefined && width !== Infinity) length(width, "width");
    if (height !== undefined && height !== Infinity) length(height, "height");
    this.width = width;
    this.height = height;
  }

  replacingUnspecifiedDimensions(by: StackSize = { width: 10, height: 10 }): StackSize {
    return { width: this.width ?? length(by.width, "width"), height: this.height ?? length(by.height, "height") };
  }
}

export type StackItem = (StackSize & {
  /** Distances from the top edge, in pixels. Defaults to the bottom edge. */
  readonly firstTextBaseline?: number;
  readonly lastTextBaseline?: number;
}) | { readonly spacer: true, readonly minLength?: number };

export interface StackLayoutOptions extends Pick<StackOptions, "spacing" | "alignment"> {
  readonly layoutDirection?: "leftToRight" | "rightToLeft";
}

/**
 * Plan a linear stack of already measured children in CSS pixels. Ideal sizes
 * and spacer minimums are hard lower bounds. Spare finite space goes equally
 * to spacers. Infinite or absent axes use the intrinsic size. Text wrapping,
 * compression and measurement of real DOM content stay with the browser.
 */
export function layoutStack(
  kind: "HStack" | "VStack" | "LazyVStack",
  children: readonly StackItem[],
  proposal: Proposal = {},
  options: StackLayoutOptions = {},
) {
  if (kind !== "HStack" && kind !== "VStack" && kind !== "LazyVStack") throw new RangeError("Expected a linear stack");
  const { spacing = 8, alignment: align = "center", layoutDirection = "leftToRight" } = options;
  if (layoutDirection !== "leftToRight" && layoutDirection !== "rightToLeft") throw new RangeError("Invalid layout direction");
  const proposed = new ProposedViewSize(proposal);
  const row = kind === "HStack";
  const axis = row ? "width" : "height", cross = row ? "height" : "width";
  const placement = alignment(align)[row ? 1 : 0];
  const baseline = row && (align === "firstTextBaseline" || align === "lastTextBaseline") ? align : undefined;
  let main = Math.max(0, children.length - 1) * length(spacing, "spacing");
  let ascent = 0, descent = 0, spacers = 0;
  const items = children.map(item => {
    if ("spacer" in item) {
      const size = length(item.minLength ?? 0, "minLength");
      spacers++;
      main += size;
      return { size, extent: 0, guide: 0, spacer: true };
    }
    const size = length(item[axis], axis);
    const extent = length(item[cross], cross);
    const guide = baseline ? length(item[baseline] ?? extent, baseline) : 0;
    if (guide > extent) throw new RangeError("Text baseline outside child");
    main += size;
    ascent = Math.max(ascent, guide);
    descent = Math.max(descent, extent - guide);
    return { size, extent, guide, spacer: false };
  });
  const available = proposed[axis];
  const other = proposed[cross];
  const total = available !== undefined && available !== Infinity ? Math.max(available, main) : main;
  const breadth = Math.max(other === undefined || other === Infinity ? 0 : other, ascent + descent);
  length(total, axis);
  length(breadth, cross);
  const share = spacers ? (total - main) / spacers : 0;
  const width = row ? total : breadth, height = row ? breadth : total;
  let cursor = 0;
  const frames = items.map(item => {
    const size = item.size + (item.spacer ? share : 0);
    const extent = placement === "stretch" ? breadth : item.extent;
    const spare = breadth - extent;
    const guide = baseline === "lastTextBaseline" ? breadth - descent : ascent;
    const position = baseline ? guide - item.guide : placement === "center" ? spare / 2 : placement === "end" ? spare : 0;
    const origin = row ? cursor : position;
    const w = row ? size : extent;
    const x = layoutDirection === "rightToLeft" ? width - origin - w : origin;
    const y = row ? position : cursor;
    cursor += size + spacing;
    return { x, y, width: w, height: row ? extent : size };
  });
  return { width, height, frames };
}
