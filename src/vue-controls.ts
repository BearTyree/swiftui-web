import { defineComponent, h, onBeforeUnmount, shallowRef, watchPostEffect, type HTMLAttributes } from "vue";
import {
  controlAttributes, controlBinding, controlRadius, controlTags, type BarOptions,
  type ContainerOptions, type ControlKind, type ControlOptions, type TextOptions,
} from "./adapter-controls.js";

export interface ToolbarProps extends HTMLAttributes, BarOptions {}
export interface TabBarProps extends HTMLAttributes, BarOptions {}
export interface GlassEffectContainerProps extends HTMLAttributes, ContainerOptions {}
export interface TextProps extends HTMLAttributes, TextOptions {}

function control<P extends HTMLAttributes & ControlOptions>(kind: ControlKind) {
  return defineComponent<P>((props, { slots }) => {
    const host = shallowRef<HTMLElement>();
    const binding = controlBinding();
    watchPostEffect(() => binding.update(host.value, kind, props));
    onBeforeUnmount(binding.dispose);
    return () => h(controlTags[kind], {
      ...controlAttributes(kind, props), ref: host, style: { borderRadius: controlRadius(props) },
    }, slots.default?.());
  }, {
    name: kind,
    props: ["cornerStyle", "cornerRadius", "animationId", "transition",
      kind === "Text" ? "font" : kind === "GlassEffectContainer" ? "spacing" : "glass"],
  });
}

export const Toolbar = control<ToolbarProps>("Toolbar");
export const TabBar = control<TabBarProps>("TabBar");
export const GlassEffectContainer = control<GlassEffectContainerProps>("GlassEffectContainer");
export const Text = control<TextProps>("Text");
