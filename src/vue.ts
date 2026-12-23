/** Optional Vue 3 adapter. Include stackCSS once for ZStack, Grid and LazyVStack. */
import {
  defineComponent, h, onBeforeUnmount, onMounted, onUpdated, shallowReactive, shallowRef, Teleport, toRaw, watchPostEffect,
  type ButtonHTMLAttributes, type DefineSetupFnComponent, type HTMLAttributes, type ObjectDirective, type PublicProps,
  type SlotsType, type UnwrapNestedRefs,
} from "vue";
import { attachAutomaticCorners } from "./automatic-corners.js";
import { attachButtonFace, buttonRadius, releaseButtonFallback, type ButtonFaceOptions, type CornerProps } from "./button-face.js";
import type { GlassSurfaceOptions } from "./backdrop.js";
import { glassBinding } from "./adapter-glass.js";
import { stackAnimation, transitionAttributes, type StackAnimationProps, type TransitionProps } from "./adapter-animation.js";
import { attachMotion, type MotionBinding, type MotionOptions } from "./motion.js";
import { Spring } from "./spring.js";
import { stackStyle, type StackKind, type StackOptions } from "./stacks.js";
import { attachLazyVStack, type LazyVStackBinding } from "./lazy-stack.js";

export { stackCSS } from "./stacks.js";
export { Animation, Transition } from "./animation.js";
export type { GlassSurfaceOptions } from "./backdrop.js";

export interface StackProps extends StackOptions, CornerProps, UnwrapNestedRefs<StackAnimationProps>, HTMLAttributes {}

function stack(kind: StackKind) {
  // Vue merges fallthrough attributes (including user styles) on the native node.
  return defineComponent<StackProps>((props, { slots }) => {
    const element = shallowRef<HTMLDivElement>();
    watchPostEffect(cleanup => {
      if (!element.value) return;
      const corners = attachAutomaticCorners(element.value, { cornerStyle: props.cornerStyle });
      cleanup(() => corners.dispose());
    });
    const animator = stackAnimation();
    watchPostEffect(() => {
      if (!props.animation) return animator.update(element.value, props.animation);
      // Vue omits private fields from the reactive type. Restore Spring's
      // original receiver before invoking its methods in the shared engine.
      const { spring, ...options } = props.animation;
      animator.update(element.value, spring ? { ...options, spring: toRaw(spring) as Spring } : options);
    });
    onBeforeUnmount(animator.dispose);
    return () => h("div", {
      ...transitionAttributes(props),
      ref: element, "data-stack": kind,
      style: { ...stackStyle(kind, props), borderRadius: props.cornerRadius == null ? undefined : props.cornerRadius + "px" },
    }, slots.default?.());
  }, {
    name: kind,
    props: ["alignment", "spacing", "columns", "minLength", "estimatedRowHeight", "cornerRadius", "cornerStyle",
      "animation", "animationId", "transition"],
  });
}

export const VStack = stack("VStack");
export const HStack = stack("HStack");
export const ZStack = stack("ZStack");
export const Grid = stack("Grid");
export const Spacer = stack("Spacer");

const PrebuiltLazyStack = stack("LazyVStack");

export type LazyVStackProps<T> = StackProps & (
  | { items: readonly T[]; itemKey(item: T): string | number; overscan?: number }
  | { items?: never; itemKey?: never; overscan?: never }
);

type LazyStackInstance<T> = InstanceType<DefineSetupFnComponent<
  LazyVStackProps<T>, {}, SlotsType<{ default: { item: T } }>
>>;

/** Pass items and itemKey to build only visible rows via v-slot="{ item }".
 * Without items the default slot stays mounted and searchable. */
export const LazyVStack = defineComponent<LazyVStackProps<unknown>, {}, string, SlotsType<{ default: { item: unknown } }>>((props, { slots }) => {
  const host = shallowRef<HTMLElement>();
  const binding = shallowRef<LazyVStackBinding<unknown>>();
  const rows = shallowReactive(new Map<symbol, { element: HTMLElement; item: unknown }>());

  watchPostEffect(cleanup => {
    const element = host.value;
    if (!element) return;
    const corners = attachAutomaticCorners(element, { cornerStyle: props.cornerStyle });
    cleanup(() => corners.dispose());
  });
  watchPostEffect(cleanup => {
    const viewport = host.value;
    if (!viewport) return;
    const stack = attachLazyVStack<unknown>(viewport, {
      items: [], key: item => props.itemKey!(item),
      spacing: props.spacing, estimatedRowHeight: props.estimatedRowHeight, overscan: props.overscan,
      renderRow(item) {
        const element = viewport.ownerDocument.createElement("div");
        element.style.cssText = "display:flex;flex-direction:column;align-items:var(--ui-lazy-align)";
        // A replaced item with the same key gets a fresh Teleport target.
        const key = Symbol();
        rows.set(key, { element, item });
        return { element, dispose() { rows.delete(key); } };
      },
    });
    binding.value = stack;
    cleanup(() => {
      binding.value = undefined;
      stack.dispose();
    });
  });
  // Track array edits and key changes separately from sizing. The shared
  // binding keeps the current scroll anchor, focused row and measurements.
  watchPostEffect(() => {
    if (props.items) binding.value?.setItems(props.items);
  });
  return () => {
    const { items, itemKey, overscan, ...stack } = props;
    if (!items) return h(PrebuiltLazyStack, stack, slots);
    if (typeof itemKey !== "function") throw new TypeError("LazyVStack requires itemKey when items are supplied");
    const style = stackStyle("LazyVStack", props);
    return h("div", {
      ref: host, "data-stack": "LazyVStack", ...transitionAttributes(props),
      style: { ...style, alignItems: "stretch", "--ui-lazy-align": style.alignItems,
        borderRadius: props.cornerRadius == null ? undefined : props.cornerRadius + "px" },
    }, Array.from(rows, ([key, { element, item }]) =>
      h(Teleport, { key, to: element }, slots.default?.({ item }) ?? [])));
  };
}, {
  name: "LazyVStack",
  props: ["items", "itemKey", "overscan", "alignment", "spacing", "columns", "minLength", "estimatedRowHeight",
    "cornerRadius", "cornerStyle", "animation", "animationId", "transition"],
}) as new <T>(props: LazyVStackProps<T> & PublicProps) => LazyStackInstance<T>;

export interface ButtonProps extends ButtonHTMLAttributes, ButtonFaceOptions, TransitionProps {}

/** Native activation, focus, form attributes and events pass through unchanged. */
export const Button = defineComponent<ButtonProps>((props, { slots }) => {
  const element = shallowRef<HTMLButtonElement>();
  const release = () => releaseButtonFallback(element.value!);
  onMounted(release);
  onUpdated(release);
  watchPostEffect(cleanup => {
    if (element.value) cleanup(attachButtonFace(element.value, {
      pressedScale: props.pressedScale, cornerRadius: props.cornerRadius, cornerStyle: props.cornerStyle,
    }));
  });
  return () => h("button", {
    ...transitionAttributes(props), ref: element, type: "button", "data-ui-button": "",
    style: { borderRadius: buttonRadius(props.cornerRadius) },
  }, slots.default?.());
}, { name: "Button", props: ["pressedScale", "cornerRadius", "cornerStyle", "animationId", "transition"] });

export interface MotionDirectiveOptions extends Omit<MotionOptions, "initialValue"> {
  readonly value: number;
}

const glass = new WeakMap<HTMLElement, ReturnType<typeof glassBinding>>();

/** Use v-glass-effect alone or pass a reactive material configuration. */
export const vGlassEffect: ObjectDirective<HTMLElement, GlassSurfaceOptions | undefined> = {
  deep: true,
  mounted(element, { value }) {
    const binding = glassBinding();
    glass.set(element, binding);
    binding.update(element, value);
  },
  updated(element, { value }) { glass.get(element)?.update(element, value); },
  beforeUnmount(element) {
    glass.get(element)?.dispose();
    glass.delete(element);
  },
};

const smooth = Spring.smooth();
const motions = new WeakMap<HTMLElement, { motion: MotionBinding, last: MotionDirectiveOptions }>();

function syncMotion(element: HTMLElement, options: MotionDirectiveOptions) {
  const previous = motions.get(element);
  // Vue proxies nested class instances. Keep Spring's private fields on its real receiver.
  const spring = options.spring ? toRaw(options.spring) : smooth;
  if (!previous || previous.last.property !== options.property ||
      previous.last.epsilon !== options.epsilon ||
      previous.last.accessibilityReduceMotion !== options.accessibilityReduceMotion) {
    previous?.motion.dispose();
    const motion = attachMotion(element, { ...options, initialValue: options.value, spring });
    motions.set(element, { motion, last: { ...options } });
    return;
  }
  if (options.value !== previous.last.value) void previous.motion.animate(options.value, { spring });
  // Snapshot the number even when a reactive options object changes in place.
  previous.last = { ...options };
}

/**
 * In <script setup>, import vMotion and set v-motion="{ property: 'translateY', value: y }".
 * The first client value is immediate. Subsequent targets inherit the current velocity.
 * Use a separate layer for the scale of a pressure-sensitive Button.
 */
export const vMotion: ObjectDirective<HTMLElement, MotionDirectiveOptions> = {
  deep: true,
  mounted(element, { value }) { syncMotion(element, value); },
  updated(element, { value }) { syncMotion(element, value); },
  beforeUnmount(element) {
    motions.get(element)?.motion.dispose();
    motions.delete(element);
  },
};

export {
  NavigationStack, NavigationLink, useDismiss, type NavigationStackProps, type NavigationLinkProps,
} from "./vue-navigation.js";

export {
  Toolbar, TabBar, GlassEffectContainer, Text,
  type ToolbarProps, type TabBarProps, type GlassEffectContainerProps, type TextProps,
} from "./vue-controls.js";
