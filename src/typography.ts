import { semanticTokens, type DynamicTypeSize } from "./environment.js";

const weights = {
  ultraLight: 100, thin: 200, light: 300, regular: 400, medium: 500,
  semibold: 600, bold: 700, heavy: 800, black: 900,
} as const;
const families = {
  default: "system-ui, -apple-system, sans-serif",
  rounded: 'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif',
  serif: 'ui-serif, "New York", Georgia, serif',
  monospaced: 'ui-monospace, "SFMono-Regular", Consolas, monospace',
} as const;

export type FontWeight = keyof typeof weights;
export type FontDesign = keyof typeof families;
export interface Font {
  /** Size and baseline spacing in CSS pixels at a 16px root and large Dynamic Type. */
  readonly size: number;
  readonly lineHeight: number;
  readonly weight: FontWeight;
}

function system(size: number, lineHeight = size * 1.25, weight: FontWeight = "regular"): Font {
  if (![size, lineHeight].every(n => Number.isFinite(n) && n > 0)) {
    throw new RangeError("Font size and line height must be positive and finite");
  }
  return Object.freeze({ size, lineHeight, weight });
}

/** Web presets. Final glyph metrics depend on the local system font. */
export const Font = Object.freeze({
  largeTitle: system(34, 41, "bold"),
  title: system(28, 34),
  title2: system(22, 28),
  title3: system(20, 25),
  headline: system(17, 22, "semibold"),
  body: system(17, 22),
  callout: system(16, 21),
  subheadline: system(15, 20),
  footnote: system(13, 18),
  caption: system(12, 16),
  caption2: system(11, 13),
  system,
});

export type FontName = Exclude<keyof typeof Font, "system">;

export interface FontOptions {
  readonly dynamicTypeSize?: DynamicTypeSize;
  readonly weight?: FontWeight;
  readonly design?: FontDesign;
  readonly italic?: boolean;
  readonly monospacedDigit?: boolean;
}

function scale(dynamicTypeSize: DynamicTypeSize) {
  const factor = Number(semanticTokens({ dynamicTypeSize }).fontScale);
  if (!Number.isFinite(factor)) throw new RangeError("Unknown Dynamic Type size");
  return factor;
}

/**
 * Assign directly to element.style or a framework's style object. By default
 * descendants respond to --ui-font-scale changes from applyEnvironment().
 * A fixed Dynamic Type category still respects the browser's root font size.
 */
export function fontStyle(font: Font = Font.body, options: FontOptions = {}) {
  const rem = font.size / 16;
  return {
    fontFamily: families[options.design ?? "default"],
    fontSize: options.dynamicTypeSize === undefined
      ? `calc(${rem}rem * var(--ui-font-scale, 1))`
      : `${rem * scale(options.dynamicTypeSize)}rem`,
    fontWeight: weights[options.weight ?? font.weight],
    lineHeight: String(font.lineHeight / font.size),
    fontStyle: options.italic ? "italic" : "normal",
    fontVariantNumeric: options.monospacedDigit ? "tabular-nums" : "normal",
  } as const;
}

const viewRoot = "[data-view]:not([data-view] *)";
const body = fontStyle();
const headings: readonly FontName[] = ["largeTitle", "title", "title2", "title3", "headline", "subheadline"];

function typeRule(selector: string, font: Font) {
  const { fontSize, fontWeight, lineHeight } = fontStyle(font);
  return `:where(${selector}) {
    --ui-font-base:${font.size / 16}rem;
    font-size:${fontSize}; font-weight:${fontWeight}; line-height:${lineHeight};
  }`;
}

/**
 * Apply body once per view tree so a label or a button can style its children
 * through normal CSS inheritance. Recalculate the inherited preset at nested
 * Dynamic Type boundaries without multiplying two environment scales.
 */
export const typographyCSS = `
:where(${viewRoot}) {
  --ui-font-base:${Font.body.size / 16}rem;
  font-family:${body.fontFamily}; line-height:${body.lineHeight};
}
:where(${viewRoot}, [data-view] [data-ui-theme]) {
  font-size:calc(var(--ui-font-base) * var(--ui-font-scale, 1));
}
${headings.map((name, i) => typeRule(`h${i + 1}[data-view="Text"]`, Font[name])).join("\n")}
${Object.entries(Font).map(([name, font]) => typeof font === "function" ? "" :
  typeRule(`[data-ui-font="${name}"]`, font)).join("\n")}`;

/** Resolve absolute CSS pixels without reading the DOM. Pass the container's
 * actual category and root size when measuring text in a custom environment. */
export function fontMetrics(
  font: Font = Font.body,
  options: FontOptions & { readonly rootFontSize?: number } = {},
) {
  const { rootFontSize = 16, dynamicTypeSize = "large" } = options;
  if (!Number.isFinite(rootFontSize) || rootFontSize <= 0) {
    throw new RangeError("Root font size must be positive and finite");
  }
  const factor = scale(dynamicTypeSize) * (rootFontSize / 16);
  const size = font.size * factor;
  const family = families[options.design ?? "default"];
  const weight = weights[options.weight ?? font.weight];
  return {
    size, lineHeight: font.lineHeight * factor,
    canvasFont: `${options.italic ? "italic " : ""}${weight} ${size}px ${family}`,
  };
}
