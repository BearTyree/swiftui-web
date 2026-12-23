<script>
  import { getAllContexts, mount, onMount, setContext, unmount } from "svelte";
  import { attachAutomaticCorners } from "../../dist/automatic-corners.js";
  import { createNavigationPages, navigationPageStyle } from "../../dist/navigation-pages.js";
  import NavigationDestination from "./NavigationDestination.svelte";
  import { navigationKey } from "./navigation.js";

  /** @type {import("./index.js").NavigationStackProps} */
  let { cornerRadius, cornerStyle, style, children, ...attributes } = $props();
  const radius = $derived(cornerRadius == null ? "" : "border-radius:" + cornerRadius + "px;");
  const pageStyle = Object.entries(navigationPageStyle).map(([key, value]) => key + ":" + value).join(";");
  /** @type {HTMLDivElement} */
  let host;
  /** @type {HTMLDivElement} */
  let root;

  // Each snippet has its own mount for as long as the engine retains the
  // page. Propagate the stack's context so nested links can push and pop.
  /** @type {import("../../dist/navigation-pages.js").NavigationPages<import("svelte").Snippet>} */
  const navigation = createNavigationPages((target, content) => {
    const page = mount(NavigationDestination, { target, context, props: { children: content } });
    return () => { void unmount(page); };
  });
  setContext(navigationKey, navigation);
  const context = getAllContexts();
  onMount(() => navigation.mount(host, root));
  $effect(() => {
    const corners = attachAutomaticCorners(host, { cornerStyle });
    return () => corners.dispose();
  });
</script>

<div {...attributes} style={"position:relative;overflow:hidden;" + radius + (style ?? "")} bind:this={host}>
  <div style={pageStyle} bind:this={root}>{@render children?.()}</div>
</div>
