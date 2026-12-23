<script>
  import Control from "./Control.svelte";

  /** @type {import("./index.js").TextProps} */
  let props = $props();
</script>

<Control {...props} kind="Text" />
