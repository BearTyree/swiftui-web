/** A value snapshot for one subtree. Resolution does not read browser state. */
export interface EnvironmentValues {
  readonly theme: Theme;
  readonly colorScheme: ColorScheme;
  readonly colorSchemeContrast: ColorSchemeContrast;
  readonly accessibilityReduceMotion: boolean;
  readonly accessibilityReduceTransparency: boolean;
  readonly layoutDirection: LayoutDirection;
  readonly controlSize: ControlSize;
  readonly dynamicTypeSize: DynamicTypeSize;
  /** A CSS color. Set null to restore the scheme's automatic tint. */
  readonly tint: string | null;
}

export type Theme = "classic" | "liquidGlass";
export type ColorScheme = "light" | "dark";
export type ColorSchemeContrast = "standard" | "increased";
export type LayoutDirection = "leftToRight" | "rightToLeft";
export type ControlSize = keyof typeof controlHeights;
export type DynamicTypeSize = keyof typeof fontScales;

export const defaultEnvironment: EnvironmentValues = Object.freeze({
  theme: "liquidGlass",
  colorScheme: "light",
  colorSchemeContrast: "standard",
  accessibilityReduceMotion: false,
  accessibilityReduceTransparency: false,
  layoutDirection: "leftToRight",
  controlSize: "regular",
  dynamicTypeSize: "large",
  tint: null,
});

/** Pass the parent's resolved snapshot to override only selected values. */
export function resolveEnvironment(
  overrides: Partial<EnvironmentValues> = {},
  parent: EnvironmentValues = defaultEnvironment,
): EnvironmentValues {
  return Object.freeze({ ...parent, ...overrides });
}

// The following scales, colors, materials and timings are web design choices.
// They are not measurements of native controls or a model of Apple's renderer.
const controlHeights = { mini: 24, small: 32, regular: 44, large: 52, extraLarge: 60 };
const fontScales = {
  xSmall: 0.82, small: 0.88, medium: 0.94, large: 1,
  xLarge: 1.12, xxLarge: 1.24, xxxLarge: 1.35,
  accessibility1: 1.65, accessibility2: 1.95, accessibility3: 2.35,
  accessibility4: 2.75, accessibility5: 3.1,
};

export type SemanticTokens = Readonly<Record<
  | "background" | "surface" | "primary" | "secondary" | "separator" | "tint"
  | "material" | "backdropFilter" | "cornerRadius" | "controlHeight"
  | "fontScale" | "animationDuration",
  string
>>;

/** Web design values, independent of native metrics. Use controlHeight as a minimum. */
export function semanticTokens(values: Partial<EnvironmentValues> = {}): SemanticTokens {
  const env = resolveEnvironment(values);
  const dark = env.colorScheme === "dark";
  const increased = env.colorSchemeContrast === "increased";
  const glass = env.theme === "liquidGlass";
  const translucent = glass && !env.accessibilityReduceTransparency && !increased;
  const surface = dark ? "#1c1c1e" : "#ffffff";
  const material = dark ? "rgb(28 28 30 / 78%)" : "rgb(255 255 255 / 78%)";
  const secondary = dark ? "#c2c2c8" : "#535358";
  const separator = dark ? "#49494e" : "#c6c6ca";
  const height = controlHeights[env.controlSize];
  return Object.freeze({
    background: dark ? "#000000" : "#f2f2f7",
    surface,
    primary: dark ? "#ffffff" : "#000000",
    secondary: increased ? (dark ? "#ebebf0" : "#303034") : secondary,
    separator: increased ? (dark ? "#a2a2aa" : "#626268") : separator,
    tint: env.tint ?? (dark ? "#65b2ff" : "#005fc8"),
    material: translucent ? material : surface,
    backdropFilter: translucent ? "saturate(160%) blur(20px)" : "none",
    cornerRadius: glass ? `${height / 2}px` : "8px",
    controlHeight: `${height}px`,
    fontScale: String(fontScales[env.dynamicTypeSize]),
    animationDuration: env.accessibilityReduceMotion ? "0ms" : glass ? "240ms" : "180ms",
  });
}

/** Individual custom properties for a style object or CSSStyleDeclaration.setProperty. */
export function environmentVariables(values: Partial<EnvironmentValues> = {}) {
  const tokens = semanticTokens(values);
  return Object.freeze({
    "--ui-background": tokens.background,
    "--ui-surface": tokens.surface,
    "--ui-primary": tokens.primary,
    "--ui-secondary": tokens.secondary,
    "--ui-separator": tokens.separator,
    "--ui-tint": tokens.tint,
    "--ui-material": tokens.material,
    "--ui-backdrop-filter": tokens.backdropFilter,
    "--ui-corner-radius": tokens.cornerRadius,
    "--ui-control-height": tokens.controlHeight,
    "--ui-font-scale": tokens.fontScale,
    "--ui-animation-duration": tokens.animationDuration,
  });
}

/** Set one complete scope without replacing unrelated inline styles. */
export function applyEnvironment(
  element: HTMLElement,
  values: Partial<EnvironmentValues> = {},
): void {
  const env = resolveEnvironment(values);
  element.dir = env.layoutDirection === "rightToLeft" ? "rtl" : "ltr";
  element.setAttribute("data-ui-theme", env.theme);
  element.style.setProperty("color-scheme", env.colorScheme);
  for (const [property, value] of Object.entries(environmentVariables(env))) {
    element.style.setProperty(property, value);
  }
}

/**
 * Apply preferences immediately and follow changes for fields without explicit
 * overrides. Disposing removes listeners and leaves the last snapshot in place.
 */
export function observeEnvironment(
  element: HTMLElement,
  overrides: Partial<EnvironmentValues> = {},
  source: Pick<Window, "matchMedia"> | null = element.ownerDocument.defaultView,
): () => void {
  const fixed = { ...overrides };
  const queries: MediaQueryList[] = [];
  function watch(field: keyof EnvironmentValues, query: string) {
    if (fixed[field] !== undefined || !source?.matchMedia) return;
    const media = source.matchMedia(query);
    queries.push(media);
    return media;
  }
  const dark = watch("colorScheme", "(prefers-color-scheme: dark)");
  const contrast = watch("colorSchemeContrast", "(prefers-contrast: more)");
  const motion = watch("accessibilityReduceMotion", "(prefers-reduced-motion: reduce)");
  const transparency = watch("accessibilityReduceTransparency", "(prefers-reduced-transparency: reduce)");
  function refresh() {
    applyEnvironment(element, {
      colorScheme: dark?.matches ? "dark" : "light",
      colorSchemeContrast: contrast?.matches ? "increased" : "standard",
      accessibilityReduceMotion: motion?.matches ?? false,
      accessibilityReduceTransparency: transparency?.matches ?? false,
      ...fixed,
    });
  }
  refresh();
  for (const query of queries) query.addEventListener("change", refresh);
  return () => {
    for (const query of queries) query.removeEventListener("change", refresh);
  };
}
