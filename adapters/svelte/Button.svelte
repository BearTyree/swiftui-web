<script>
  import { attachButtonFace, buttonRadius, releaseButtonFallback } from "../../dist/button-face.js";
  import { transitionAttributes } from "../../dist/adapter-animation.js";

  /** @type {import("./index.js").ButtonProps} */
  let {
    cornerRadius, cornerStyle, pressedScale, animationId, transition, type = "button", style, children, ...attributes
  } = $props();

  /** @type {HTMLButtonElement | undefined} */
  let button = $state();
  $effect(() => {
    // Svelte replaces the inline style string when it changes. Reapply the clip then, too.
    void style;
    if (!button) return;
    releaseButtonFallback(button);
    return attachButtonFace(button, { cornerRadius, cornerStyle, pressedScale });
  });
</script>

<button {...attributes} {...transitionAttributes({ animationId, transition })}
        {type} data-ui-button="" style={"border-radius:" + buttonRadius(cornerRadius) + ";" + (style ?? "")} bind:this={button}>
  {@render children?.()}
</button>
