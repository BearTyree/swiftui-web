import { transitionAttributes, type TransitionProps } from "./adapter-animation.js";
import { sameGlassOptions } from "./adapter-glass.js";
import { attachAutomaticCorners } from "./automatic-corners.js";
import type { GlassSurfaceOptions } from "./backdrop.js";
import { attachBar } from "./bars.js";
import type { CornerProps } from "./button-face.js";
import { attachGlassEffectContainer } from "./glass-container.js";
import type { FontName } from "./typography.js";
import { installViewStyles } from "./views.js";

export interface BarOptions extends CornerProps, TransitionProps {
  /** Glass is on by default. Pass false for a plain bar. */
  readonly glass?: boolean | GlassSurfaceOptions | undefined;
}
export interface ContainerOptions extends CornerProps, TransitionProps {
  /** Distance at which neighboring glass surfaces merge, in CSS pixels. */
  readonly spacing?: number | undefined;
}
export interface TextOptions extends CornerProps, TransitionProps {
  readonly font?: FontName | undefined;
}

export const controlTags = {
  Toolbar: "div", TabBar: "nav", GlassEffectContainer: "div", Text: "span",
} as const;
export type ControlKind = keyof typeof controlTags;
export type ControlOptions = BarOptions & ContainerOptions & TextOptions;

export function controlAttributes(kind: ControlKind, props: ControlOptions) {
  // The container reads the member's corner choice when drawing a joined contour.
  const corner = typeof props.glass === "object" ? props.glass.cornerStyle ?? props.cornerStyle : props.cornerStyle;
  return {
    "data-view": kind,
    ...(corner ? { "data-ui-corner-style": corner } : {}),
    ...(props.font ? { "data-ui-font": props.font } : {}),
    ...transitionAttributes(props),
  };
}

export function controlRadius({ cornerRadius, glass }: ControlOptions) {
  const radius = typeof glass === "object" ? glass.radius ?? cornerRadius : cornerRadius;
  if (radius == null) return undefined;
  if (!Number.isFinite(radius) || radius < 0) throw new RangeError("Invalid corner radius");
  return radius + "px";
}

// Keep the material, child focus, and any live interaction across ordinary
// renders. Snapshot options so reactive objects can also change in place.
export function controlBinding() {
  let active: {
    node: HTMLElement;
    kind: ControlKind;
    glass: GlassSurfaceOptions | false;
    spacing: number | undefined;
    cornerStyle: CornerProps["cornerStyle"];
    release(): void;
  } | undefined;

  function dispose() {
    active?.release();
    active = undefined;
  }

  function update(node: HTMLElement | null | undefined, kind: ControlKind, props: ControlOptions) {
    if (!node) return dispose();
    const { spacing, cornerStyle } = props;
    const bar = kind === "Toolbar" || kind === "TabBar";
    const glass: GlassSurfaceOptions | false = bar && props.glass !== false
      ? { ...(typeof props.glass === "object" ? props.glass : {}) } : false;
    if (glass && cornerStyle) glass.cornerStyle ??= cornerStyle;
    if (active?.node === node && active.kind === kind && active.spacing === spacing &&
        active.cornerStyle === cornerStyle && (glass === active.glass ||
          (glass && active.glass && sameGlassOptions(active.glass, glass)))) return;
    dispose();

    const tree = node.getRootNode();
    const removeStyles = installViewStyles("host" in tree ? tree as ShadowRoot : node.ownerDocument);
    let corners: ReturnType<typeof attachAutomaticCorners> | undefined;
    let binding: { dispose(): void } | undefined;
    function release() {
      binding?.dispose();
      corners?.dispose();
      removeStyles();
    }
    try {
      if (!glass) corners = attachAutomaticCorners(node, { cornerStyle });
      if (bar) binding = attachBar(node, glass);
      if (kind === "GlassEffectContainer") {
        binding = attachGlassEffectContainer(node, spacing === undefined ? {} : { spacing });
      }
      active = { node, kind, glass, spacing, cornerStyle, release };
    } catch (error) {
      release();
      throw error;
    }
  }
  return { update, dispose };
}
