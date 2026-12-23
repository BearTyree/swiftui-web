<script>
  /** @type {{ item: any, renderRow: import("svelte").Snippet<[any]> }} */
  let { item, renderRow } = $props();
</script>

{@render renderRow(item)}
