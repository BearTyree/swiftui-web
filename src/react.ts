"use client";

import {
  createContext, createElement, forwardRef, useContext, useEffect, useImperativeHandle,
  useLayoutEffect, useMemo, useRef, useState,
  type ButtonHTMLAttributes, type HTMLAttributes, type ReactElement, type ReactNode, type Ref, type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { GlassSurfaceOptions } from "./backdrop.js";
import { glassBinding } from "./adapter-glass.js";
import { stackAnimation, transitionAttributes, type StackAnimationProps, type TransitionProps } from "./adapter-animation.js";
import { attachAutomaticCorners } from "./automatic-corners.js";
import { attachButtonFace, buttonRadius, releaseButtonFallback, type ButtonFaceOptions, type CornerProps } from "./button-face.js";
import { attachMotion, type MotionBinding, type MotionOptions } from "./motion.js";
import { attachLazyVStack, type LazyVStackBinding } from "./lazy-stack.js";
import { attachNavigationStack, type NavigationStack as StackBinding } from "./navigation.js";
import { stackStyle, type StackKind, type StackOptions } from "./stacks.js";

export { stackCSS } from "./stacks.js";
export { Animation, Transition } from "./animation.js";
export type { GlassSurfaceOptions } from "./backdrop.js";

const useBeforePaint = typeof document === "undefined" ? useEffect : useLayoutEffect;

export interface StackProps extends HTMLAttributes<HTMLDivElement>, StackOptions, CornerProps, StackAnimationProps {}

function useStackCorners(host: RefObject<HTMLElement | null>, cornerStyle: CornerProps["cornerStyle"]) {
  useBeforePaint(() => {
    const corners = attachAutomaticCorners(host.current!, { cornerStyle });
    return () => corners.dispose();
  }, [host, cornerStyle]);
}

function stack(kind: StackKind) {
  const Component = forwardRef<HTMLDivElement, StackProps>(function Stack(
    { alignment, spacing, columns, minLength, estimatedRowHeight, cornerRadius, cornerStyle,
      animation, animationId, transition, style, ...attributes }, ref,
  ) {
    const host = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => host.current!, []);
    useStackCorners(host, cornerStyle);
    const animator = useMemo(stackAnimation, []);
    useBeforePaint(() => animator.update(host.current, animation), [animator, animation]);
    useBeforePaint(() => animator.dispose, [animator]);
    const base = stackStyle(kind, { alignment, spacing, columns, minLength, estimatedRowHeight });
    return createElement("div", {
      ...attributes, ...transitionAttributes({ animationId, transition }), ref: host, "data-stack": kind,
      style: { ...base, borderRadius: cornerRadius, ...style },
    });
  });
  Component.displayName = kind;
  return Component;
}

export const VStack = stack("VStack");
export const HStack = stack("HStack");
export const ZStack = stack("ZStack");
const ChildStack = stack("LazyVStack");
export const Grid = stack("Grid");
export const Spacer = stack("Spacer");

interface LazyRows<T> {
  readonly items: readonly T[];
  readonly itemKey: (item: T) => string | number;
  readonly renderRow: (item: T) => ReactNode;
  readonly overscan?: number;
  readonly children?: never;
}
type LazyHost = StackProps & { ref?: Ref<HTMLDivElement> };
export type LazyVStackProps<T = unknown> = LazyHost & (LazyRows<T> | {
  readonly items?: never;
  readonly itemKey?: never;
  readonly renderRow?: never;
  readonly overscan?: never;
});

/** Pass children to keep them searchable, or items and a renderer for a bounded viewport. */
export function LazyVStack<T>(props: LazyVStackProps<T>): ReactElement {
  if (props.items === undefined) return createElement(ChildStack, props);
  if (typeof props.itemKey !== "function" || typeof props.renderRow !== "function") {
    throw new TypeError("LazyVStack requires itemKey and renderRow when items are supplied");
  }
  return createElement(WindowedStack<T>, props);
}

function WindowedStack<T>({
  items, itemKey, renderRow, overscan, ref, style, ...props
}: LazyHost & LazyRows<T>) {
  const { estimatedRowHeight, spacing, alignment } = props;
  const host = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => host.current!, []);
  const binding = useRef<LazyVStackBinding<T> | null>(null);
  const key = useRef(itemKey);
  const nextId = useRef(0);
  const [rows, setRows] = useState<{ id: number; item: T; element: HTMLElement }[]>([]);

  // Leave the server shell empty until we can measure its actual viewport.
  // Only sizing changes need a new binding. Inline callbacks must not reset
  // scroll, focus or mounted React state on every render.
  useBeforePaint(() => {
    const node = host.current!;
    const stack = binding.current = attachLazyVStack<T>(node, {
      items: [], estimatedRowHeight, spacing, overscan,
      key: item => key.current(item),
      renderRow(item) {
        const element = node.ownerDocument.createElement("div");
        element.style.cssText = "display:flex;flex-direction:column;align-items:var(--ui-lazy-align)";
        const row = { id: ++nextId.current, item, element };
        setRows(current => [...current, row]);
        return { element, dispose() { setRows(current => current.filter(entry => entry !== row)); } };
      },
    });
    return () => {
      binding.current = null;
      stack.dispose();
    };
  }, [estimatedRowHeight, spacing, overscan]);
  useBeforePaint(() => {
    key.current = itemKey;
    binding.current!.setItems(items);
  }, [items, itemKey, estimatedRowHeight, spacing, overscan]);

  // The engine's single list fills the cross axis. Each row aligns its own
  // contents, including portals created long after the parent committed.
  const layout = { "--ui-lazy-align": stackStyle("VStack", { alignment }).alignItems, ...style };
  return createElement(ChildStack, { ...props, ref: host, alignment: "stretch", style: layout },
    rows.map(row => createPortal(renderRow(row.item), row.element, row.id)));
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonFaceOptions, TransitionProps {}

/** Native activation and ref with spring feedback and continuous corners. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { pressedScale, cornerRadius, cornerStyle, animationId, transition, type = "button", style, ...attributes }, ref,
) {
  const button = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => button.current!, []);
  useBeforePaint(() => attachButtonFace(button.current!, { pressedScale, cornerRadius, cornerStyle }),
    [pressedScale, cornerRadius, cornerStyle]);
  useBeforePaint(() => releaseButtonFallback(button.current!));
  return createElement("button", {
    ...attributes, ...transitionAttributes({ animationId, transition }), type, ref: button, "data-ui-button": "",
    style: { borderRadius: buttonRadius(cornerRadius), ...style },
  });
});

export interface MotionProps extends Omit<MotionOptions, "initialValue"> {
  readonly value: number;
}

/** Apply a glass material to a native element, following conditional ref changes. */
export function useGlassEffect(ref: RefObject<HTMLElement | null>, options: GlassSurfaceOptions = {}): void {
  const glass = useMemo(glassBinding, []);
  useBeforePaint(() => glass.update(ref.current, options));
  useBeforePaint(() => glass.dispose, [glass]);
}

/**
 * Pass a DOM ref and the current target, e.g.
 * useMotion(ref, { property: "translateY", value: open ? 0 : 80 }).
 * Mount at the current value and carry velocity through subsequent changes.
 * Don't set the same CSS channel through React style or another binding.
 */
export function useMotion(ref: RefObject<HTMLElement | null>, options: MotionProps): void {
  const active = useRef<{ node: HTMLElement; options: MotionProps; binding: MotionBinding } | null>(null);
  // A ref can become empty or point to a different node without its identity
  // changing. Check it on each commit while keeping the binding across renders.
  useBeforePaint(() => {
    const node = ref.current;
    const previous = active.current;
    const { spring, value, ...config } = options;
    if (previous && node === previous.node && config.property === previous.options.property &&
        config.epsilon === previous.options.epsilon &&
        config.accessibilityReduceMotion === previous.options.accessibilityReduceMotion) {
      if (value !== previous.options.value) {
        void previous.binding.animate(value, spring ? { spring } : {});
      }
      previous.options = { ...options };
      return;
    }
    previous?.binding.dispose();
    active.current = node && { node, options: { ...options }, binding: attachMotion(node, { ...config, initialValue: value }) };
  });
  useBeforePaint(() => () => {
    active.current?.binding.dispose();
    active.current = null;
  }, []);
}

interface Navigation {
  push(destination: ReactNode, source: HTMLButtonElement, zoom: boolean): void;
  dismiss(): Promise<void>;
}
interface Page {
  key: number;
  node: HTMLDivElement;
  content: ReactNode;
}
const NavigationContext = createContext<Navigation | null>(null);

function useNavigation(): Navigation {
  const value = useContext(NavigationContext);
  if (!value) throw new Error("NavigationLink and useDismiss require a NavigationStack");
  return value;
}

/** Pop the top destination, including an in-progress push. */
export function useDismiss(): () => Promise<void> {
  return useNavigation().dismiss;
}

export interface NavigationLinkProps extends ButtonProps {
  readonly destination: ReactNode;
  /** Use zoom when the button and the top of the destination show the same image. */
  readonly navigationTransition?: "slide" | "zoom";
}

export const NavigationLink = forwardRef<HTMLButtonElement, NavigationLinkProps>(function NavigationLink(
  { destination, navigationTransition, onClick, ...props }, ref,
) {
  const navigation = useNavigation();
  return createElement(Button, {
    ...props, ref,
    onClick(event) {
      onClick?.(event);
      if (!event.defaultPrevented) {
        navigation.push(destination, event.currentTarget, navigationTransition === "zoom");
      }
    },
  });
});

const pageStyle = {
  position: "absolute", inset: "0", isolation: "isolate", overflow: "auto",
  background: "var(--ui-surface, Canvas)",
} as const;

/**
 * Give the stack a definite height. Reserve the leading 24px on pushed pages
 * for swipe-back. Destinations are captured at push time and rendered as
 * portals into the shared navigation engine's page wrappers.
 * Each retains its own state, scroll position and focus through nested pushes.
 * The caller owns browser history.
 */
export function NavigationStack({
  children, style, cornerRadius, cornerStyle, ...attributes
}: HTMLAttributes<HTMLDivElement> & CornerProps) {
  const host = useRef<HTMLDivElement>(null);
  useStackCorners(host, cornerStyle);
  const root = useRef<HTMLDivElement>(null);
  const controller = useRef<StackBinding | null>(null);
  const sequence = useRef(0);
  const [pages, setPages] = useState<Page[]>([]);
  useBeforePaint(() => {
    const container = host.current!;
    const stack = controller.current = attachNavigationStack(container, root.current!);
    // Gestures can pop independently of React. Keep the destination visible
    // until the engine removes its page at the very end of the animation.
    const observer = new MutationObserver(records => {
      const removed = new Set<Node>();
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node.nodeType === 1 && (node as Element).hasAttribute("data-navigation-page")) removed.add(node);
        }
      }
      if (removed.size) setPages(items => items.filter(item => !removed.has(item.node)));
    });
    observer.observe(container, { childList: true });
    return () => {
      observer.disconnect();
      controller.current = null;
      stack.dispose();
    };
  }, []);

  const navigation = useMemo<Navigation>(() => ({
    push(content, source, zoom) {
      const stack = controller.current;
      if (!stack) return;
      const node = source.ownerDocument.createElement("div");
      node.dataset.navigationPage = "";
      node.tabIndex = -1;
      Object.assign(node.style, pageStyle);
      source.focus({ preventScroll: true });
      const transition = zoom ? { source } : {};
      void stack.push(node, { focus: node, ...transition });
      const page = { key: ++sequence.current, node, content };
      setPages(items => [...items, page]);
    },
    dismiss: () => controller.current?.pop() ?? Promise.resolve(),
  }), []);

  return createElement(NavigationContext.Provider, { value: navigation },
    createElement("div", {
      ...attributes, ref: host, style: { position: "relative", overflow: "hidden", borderRadius: cornerRadius, ...style },
    },
    createElement("div", { ref: root, style: pageStyle }, children),
    pages.map(page => createPortal(page.content, page.node, page.key))));
}

export {
  Toolbar, TabBar, GlassEffectContainer, Text,
  type ToolbarProps, type TabBarProps, type GlassEffectContainerProps, type TextProps,
} from "./react-controls.js";
