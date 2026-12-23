<script>
  import Button from "./Button.svelte";
  import { useNavigation } from "./navigation.js";

  /** @type {import("./index.js").NavigationLinkProps} */
  let { destination, navigationTransition, onclick, ...attributes } = $props();
  const navigation = useNavigation();

  /** @type {import("svelte/elements").MouseEventHandler<HTMLButtonElement>} */
  function activate(event) {
    onclick?.call(event.currentTarget, event);
    if (!event.defaultPrevented) {
      navigation.push(destination, event.currentTarget, navigationTransition === "zoom");
    }
  }
</script>

<Button {...attributes} onclick={activate} />
