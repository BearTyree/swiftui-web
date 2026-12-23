<script>
  import Control from "./Control.svelte";

  /** @type {import("./index.js").GlassEffectContainerProps} */
  let props = $props();
</script>

<Control {...props} kind="GlassEffectContainer" />
