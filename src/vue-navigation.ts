import {
  defineComponent, h, inject, isVNode, onBeforeUnmount, onMounted, provide, shallowRef, Teleport,
  watchPostEffect, type Component, type HTMLAttributes, type InjectionKey, type VNodeChild,
} from "vue";
import { attachAutomaticCorners } from "./automatic-corners.js";
import type { CornerProps } from "./button-face.js";
import { createNavigationPages, navigationPageStyle, type NavigationPages } from "./navigation-pages.js";
import { Button, type ButtonProps } from "./vue.js";

type Destination = () => VNodeChild;
const navigationKey: InjectionKey<NavigationPages<Destination>> = Symbol("NavigationStack");

function useNavigation() {
  const navigation = inject(navigationKey, null);
  if (!navigation) throw new Error("NavigationLink and useDismiss require a NavigationStack");
  return navigation;
}

/** Call in setup() under a NavigationStack to pop the top page. */
export function useDismiss(): () => Promise<void> {
  return useNavigation().dismiss;
}

export interface NavigationLinkProps extends ButtonProps {
  /** Alternatively, supply a named destination slot. */
  readonly destination?: Component | VNodeChild;
  readonly navigationTransition?: "slide" | "zoom";
}

function renderDestination(content: NavigationLinkProps["destination"]): VNodeChild {
  if (content == null || isVNode(content) || Array.isArray(content)) return content;
  return typeof content === "object" || typeof content === "function" ? h(content) : content;
}

export const NavigationLink = defineComponent<NavigationLinkProps>((props, { slots, emit }) => {
  const navigation = useNavigation();
  function activate(event: MouseEvent) {
    emit("click", event);
    if (event.defaultPrevented) return;
    const content = props.destination;
    const destination = slots.destination ?? (() => renderDestination(content));
    navigation.push(destination, event.currentTarget as HTMLButtonElement, props.navigationTransition === "zoom");
  }
  return () => h(Button, { onClick: activate }, slots.default);
}, { name: "NavigationLink", props: ["destination", "navigationTransition"], emits: ["click"] });

export type NavigationStackProps = HTMLAttributes & CornerProps;

export const NavigationStack = defineComponent<NavigationStackProps>((props, { slots }) => {
  const host = shallowRef<HTMLDivElement>();
  const root = shallowRef<HTMLDivElement>();
  const pages = shallowRef<{ key: number; node: HTMLDivElement; content: Destination }[]>([]);
  let sequence = 0;
  const navigation = createNavigationPages<Destination>((node, content) => {
    pages.value = [...pages.value, { key: ++sequence, node, content }];
    return () => { pages.value = pages.value.filter(page => page.node !== node); };
  });
  provide(navigationKey, navigation);
  let dispose: (() => void) | undefined;
  onMounted(() => { dispose = navigation.mount(host.value!, root.value!); });
  onBeforeUnmount(() => dispose?.());
  watchPostEffect(cleanup => {
    if (!host.value) return;
    const corners = attachAutomaticCorners(host.value, { cornerStyle: props.cornerStyle });
    cleanup(() => corners.dispose());
  });

  return () => h("div", {
    ref: host,
    style: {
      position: "relative", overflow: "hidden",
      borderRadius: props.cornerRadius == null ? undefined : props.cornerRadius + "px",
    },
  }, [
    h("div", { ref: root, style: navigationPageStyle }, slots.default?.()),
    ...pages.value.map(page => h(Teleport, { key: page.key, to: page.node }, [page.content()])),
  ]);
}, { name: "NavigationStack", props: ["cornerRadius", "cornerStyle"] });
