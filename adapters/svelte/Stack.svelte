<script>
  import { attachAutomaticCorners } from "../../dist/automatic-corners.js";
  import { stackAnimation, transitionAttributes } from "../../dist/adapter-animation.js";
  import { stackStyleText } from "../../dist/stacks.js";

  /** @type {import("./index.js").StackProps & {kind: import("../../dist/stacks.js").StackKind}} */
  let {
    kind, alignment, spacing, columns, minLength, estimatedRowHeight, cornerRadius, cornerStyle,
    animation, animationId, transition, style, children, ...attributes
  } = $props();

  const layout = $derived(stackStyleText(kind, {
    alignment, spacing, columns, minLength, estimatedRowHeight,
  }));
  const radius = $derived(cornerRadius == null ? "" : "border-radius:" + cornerRadius + "px;");
  /** @type {HTMLDivElement | undefined} */
  let host = $state();
  const animator = stackAnimation();
  $effect(() => animator.update(host, animation));
  $effect(() => animator.dispose);
  $effect(() => {
    if (!host) return;
    const corners = attachAutomaticCorners(host, { cornerStyle });
    return () => corners.dispose();
  });
</script>

<div {...attributes} {...transitionAttributes({ animationId, transition })}
     data-stack={kind} style={layout + ";" + radius + (style ?? "")} bind:this={host}>
  {@render children?.()}
</div>
