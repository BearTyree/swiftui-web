import type { Component, Snippet } from "svelte";
import type { HTMLButtonAttributes, SvelteHTMLElements } from "svelte/elements";
import type { CornerProps } from "../../dist/button-face.js";
import type { StackOptions } from "../../dist/stacks.js";
import type { MotionOptions } from "../../dist/motion.js";
import type { GlassSurfaceOptions } from "../../dist/backdrop.js";
import type { StackAnimationProps, TransitionProps } from "../../dist/adapter-animation.js";

export { stackCSS, type StackOptions } from "../../dist/stacks.js";
export { Animation, Transition } from "../../dist/animation.js";
export type { GlassSurfaceOptions } from "../../dist/backdrop.js";

/** Apply to a native element with use:glassEffect. */
export function glassEffect(element: HTMLElement, options?: GlassSurfaceOptions): {
  update(options?: GlassSurfaceOptions): void;
  destroy(): void;
};

export type StackProps = StackOptions & CornerProps & StackAnimationProps & SvelteHTMLElements["div"];
export type ButtonProps = HTMLButtonAttributes & CornerProps & TransitionProps & {
  /** Defaults to 0.96. Use 1 to leave scale unowned. */
  pressedScale?: number;
};

export const VStack: Component<StackProps>;
export const HStack: Component<StackProps>;
export const ZStack: Component<StackProps>;
/** With items, only visible rows plus overscan mount. Supply a bounded height. */
export type LazyVStackProps<T> =
  | (StackProps & { items?: never; itemKey?: never; renderRow?: never; overscan?: never })
  | (Omit<StackProps, "children" | "animation" | "columns" | "minLength"> & {
      items: readonly T[];
      itemKey: (item: T) => string | number;
      renderRow: Snippet<[T]>;
      overscan?: number;
      children?: never;
    });
export const LazyVStack: {
  new <T>(options: import("svelte").ComponentConstructorOptions<LazyVStackProps<T>>):
    import("svelte").SvelteComponent<LazyVStackProps<T>>;
  <T>(this: void, internals: Parameters<Component>[0], props: LazyVStackProps<T>): ReturnType<Component>;
};
export const Grid: Component<StackProps>;
export const Spacer: Component<StackProps>;
export const Button: Component<ButtonProps>;

export type MotionProps = Omit<MotionOptions, "initialValue"> & { value: number };
/** Svelte action. Use on a native element, e.g. use:motion={{ property: "translateX", value: x }}. */
export function motion(element: HTMLElement, options: MotionProps): {
  update(options: MotionProps): void;
  destroy(): void;
};

export type NavigationStackProps = CornerProps & SvelteHTMLElements["div"];
export type NavigationLinkProps = ButtonProps & {
  destination: Snippet;
  navigationTransition?: "slide" | "zoom";
};
export const NavigationStack: Component<NavigationStackProps>;
export const NavigationLink: Component<NavigationLinkProps>;
/** Call during component initialization under a NavigationStack. */
export function useDismiss(): () => Promise<void>;

import type { BarOptions, ContainerOptions, TextOptions } from "../../dist/adapter-controls.js";

export type ToolbarProps = BarOptions & SvelteHTMLElements["div"];
export type TabBarProps = BarOptions & SvelteHTMLElements["nav"];
export type GlassEffectContainerProps = ContainerOptions & SvelteHTMLElements["div"];
export type TextProps = TextOptions & SvelteHTMLElements["span"];
export const Toolbar: Component<ToolbarProps>;
export const TabBar: Component<TabBarProps>;
export const GlassEffectContainer: Component<GlassEffectContainerProps>;
export const Text: Component<TextProps>;
