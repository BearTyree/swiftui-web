<script>
  import { getAllContexts, mount, unmount } from "svelte";
  import { attachLazyVStack } from "../../dist/lazy-stack.js";
  import { attachAutomaticCorners } from "../../dist/automatic-corners.js";
  import { transitionAttributes } from "../../dist/adapter-animation.js";
  import { stackStyleText } from "../../dist/stacks.js";
  import Stack from "./Stack.svelte";
  import LazyRow from "./LazyRow.svelte";

  /** @type {import("./index.js").LazyVStackProps<any>} */
  let {
    items, itemKey, renderRow, overscan, spacing, estimatedRowHeight, alignment,
    cornerRadius, cornerStyle, animationId, transition, style, ...attributes
  } = $props();

  const context = typeof document === "undefined" ? new Map() : getAllContexts();
  const radius = $derived(cornerRadius == null ? "" : "border-radius:" + cornerRadius + "px;");
  /** @type {HTMLDivElement | undefined} */
  let host = $state();
  /** @type {import("../../dist/lazy-stack.js").LazyVStackBinding<any> | undefined} */
  let stack = $state.raw();

  $effect(() => {
    if (!host) return;
    const corners = attachAutomaticCorners(host, { cornerStyle });
    return () => corners.dispose();
  });

  // The binding owns placement. Mount only the snippets it requests and
  // pass through context so rows can contain navigation links and providers.
  $effect(() => {
    if (!host || !itemKey) return;
    const doc = host.ownerDocument;
    const rowStyle = stackStyleText("VStack", { alignment, spacing: 0 });
    const binding = attachLazyVStack(host, {
      items: [], key: itemKey, spacing, estimatedRowHeight, overscan,
      renderRow(item) {
        const element = doc.createElement("div");
        element.style.cssText = rowStyle;
        const row = mount(LazyRow, {
          target: element, context, props: {
            item,
            get renderRow() {
              if (!renderRow) throw new TypeError("A lazy stack with items requires a renderRow snippet");
              return renderRow;
            },
          },
        });
        return { element, dispose() { void unmount(row); } };
      },
    });
    stack = binding;
    return () => {
      binding.dispose();
      stack = undefined;
    };
  });
  $effect(() => {
    if (stack && items) stack.setItems(items);
  });
</script>

{#if items !== undefined}
  <div {...attributes} {...transitionAttributes({ animationId, transition })}
       data-stack="LazyVStack" style={"min-inline-size:0;overflow-y:auto;" + radius + (style ?? "")} bind:this={host}></div>
{:else}
  <Stack {...attributes} kind="LazyVStack" {spacing} {estimatedRowHeight} {alignment}
         {cornerRadius} {cornerStyle} {animationId} {transition} {style} />
{/if}
