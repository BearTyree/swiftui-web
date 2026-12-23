<script>
  import { controlAttributes, controlBinding, controlRadius, controlTags } from "../../dist/adapter-controls.js";

  /** @type {import("../../dist/adapter-controls.js").ControlOptions & import("svelte/elements").HTMLAttributes<HTMLElement> & {kind: import("../../dist/adapter-controls.js").ControlKind}} */
  let { kind, glass, spacing, font, cornerStyle, cornerRadius, animationId, transition, children, style, ...attributes } = $props();

  const radius = $derived(controlRadius({ cornerRadius, glass }));
  const binding = controlBinding();
  /** @type {HTMLElement | undefined} */
  let host = $state();
  $effect(() => binding.update(host, kind, { glass, spacing, cornerStyle }));
  $effect(() => binding.dispose);
</script>

<svelte:element this={controlTags[kind]} {...attributes}
    {...controlAttributes(kind, { font, glass, cornerStyle, animationId, transition })}
    style={(radius ? "border-radius:" + radius + ";" : "") + (style ?? "")} bind:this={host}>
  {@render children?.()}
</svelte:element>
