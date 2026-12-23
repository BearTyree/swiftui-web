<script>
  import Control from "./Control.svelte";

  /** @type {import("./index.js").ToolbarProps} */
  let props = $props();
</script>

<Control {...props} kind="Toolbar" />
