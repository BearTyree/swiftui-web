"use client";

import {
  createElement, forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef,
  type HTMLAttributes,
} from "react";
import {
  controlAttributes, controlBinding, controlRadius, controlTags, type BarOptions,
  type ContainerOptions, type ControlKind, type ControlOptions, type TextOptions,
} from "./adapter-controls.js";

const useBeforePaint = typeof document === "undefined" ? useEffect : useLayoutEffect;

export interface ToolbarProps extends HTMLAttributes<HTMLDivElement>, BarOptions {}
export interface TabBarProps extends HTMLAttributes<HTMLElement>, BarOptions {}
export interface GlassEffectContainerProps extends HTMLAttributes<HTMLDivElement>, ContainerOptions {}
export interface TextProps extends HTMLAttributes<HTMLSpanElement>, TextOptions {}

function control<T extends HTMLElement, P extends HTMLAttributes<T> & ControlOptions>(kind: ControlKind) {
  const Component = forwardRef<T, P>(function Control({
    glass, spacing, font, cornerStyle, cornerRadius, animationId, transition, style, ...attributes
  }, ref) {
    const host = useRef<T>(null);
    useImperativeHandle(ref, () => host.current!, []);
    const binding = useMemo(controlBinding, []);
    useBeforePaint(() => binding.update(host.current, kind, { glass, spacing, cornerStyle }));
    useBeforePaint(() => binding.dispose, [binding]);
    return createElement(controlTags[kind], {
      ...attributes, ...controlAttributes(kind, { font, glass, cornerStyle, animationId, transition }), ref: host,
      style: { borderRadius: controlRadius({ cornerRadius, glass }), ...style },
    });
  });
  Component.displayName = kind;
  return Component;
}

export const Toolbar = control<HTMLDivElement, ToolbarProps>("Toolbar");
export const TabBar = control<HTMLElement, TabBarProps>("TabBar");
export const GlassEffectContainer = control<HTMLDivElement, GlassEffectContainerProps>("GlassEffectContainer");
export const Text = control<HTMLSpanElement, TextProps>("Text");
