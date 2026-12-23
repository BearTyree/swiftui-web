<script>
  import Stack from "./Stack.svelte";

  /** @type {import("./index.js").StackProps} */
  let props = $props();
</script>

<Stack {...props} kind="ZStack" />
