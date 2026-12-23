<script>
  import Control from "./Control.svelte";

  /** @type {import("./index.js").TabBarProps} */
  let props = $props();
</script>

<Control {...props} kind="TabBar" />
