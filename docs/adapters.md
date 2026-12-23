# Framework adapters

Run `npm ci`, `npm run build` and `npm pack` in the library directory. In the consuming app, install the resulting archive with `npm install /path/to/swiftui-web-engines-0.0.1.tgz`. Using the archive lets the adapter share the app's framework runtime. Choose the entry point for the framework already in the app.

| Entry point | Peer dependencies | Motion binding |
| --- | --- | --- |
| `swiftui-web-engines/react` | React 19 and React DOM 19 | `useMotion` hook |
| `swiftui-web-engines/vue` | Vue 3.5 or later in 3.x | `v-motion` directive |
| `swiftui-web-engines/svelte` | Svelte 5 with a bundler that compiles `.svelte` files | `motion` action |

All three expose the same stacks, buttons, text, bars and navigation components. Import `Animation` and `Transition` directly from your adapter. The root entry point supplies the shared `Spring` class and [interaction engines](interaction.md) without importing a UI framework.

Jump to the working examples for [React](#react-and-nextjs-app-router), [Vue](#vue) or [Svelte](#svelte).

## Continuous corners

`Button` has a 12 px continuous radius by default. Stacks, grids and spacers start square. Give one a `cornerRadius` in CSS pixels or set its CSS `border-radius` and the adapter smooths the corners automatically. An inline style can override the radius prop.

| Framework | Rounded stack | Button with circular corner arcs |
| --- | --- | --- |
| React and Svelte | `<HStack cornerRadius={18}>…</HStack>` | `<Button cornerStyle="circular">Play</Button>` |
| Vue | `<HStack :corner-radius="18">…</HStack>` | `<Button corner-style="circular">Play</Button>` |

Use a radius of zero for square corners. At half the shorter side or more, a rectangle becomes a continuous capsule and a square stays circular. To smooth a fully rounded square too, set `cornerStyle="continuous"` (`corner-style="continuous"` in Vue).

Server-rendered HTML uses the CSS radius. On mount or hydration, the adapter measures the element and applies the curve. It follows size and radius changes and keeps the curve in place during keyboard focus, leaving room for the focus ring. Glass surfaces draw their own corners using the material settings below.

## Bars and text

`Toolbar` renders a `div` and `TabBar` renders a `nav`. Both apply regular glass on mount. Use `glass={false}` for a plain wrapper or `glass={{ material: "clear", radius: 18 }}` for a clear bar. In Vue use `:glass="false"` or `:glass="{ material: 'clear', radius: 18 }"`. Supply a navigation label, links and the current selection in your app.

`GlassEffectContainer` lets neighboring glass surfaces with matching material, tint and artwork settings share a contour. Its `spacing` prop sets the joining distance in CSS pixels, 16 by default. Set the physical gap separately in CSS. Each control keeps its own click target. In this React example the bars are 8 pixels apart.

```tsx
"use client";
import { Button, GlassEffectContainer, TabBar, Text, Toolbar } from "swiftui-web-engines/react";

export function LibraryBar({ play }: { play: () => void }) {
  return (
    <GlassEffectContainer spacing={16} style={{ gap: 8 }}>
      <Toolbar>
        <Button onClick={play}>Play</Button>
        <Text font="footnote">Low Tide</Text>
      </Toolbar>
      <TabBar aria-label="Library">
        <a href="#songs">Songs</a>
        <a href="#albums">Albums</a>
      </TabBar>
    </GlassEffectContainer>
  );
}
```

`Text` renders a `span`. Give it a semantic `font` such as `"headline"`, `"body"` or `"footnote"`. Use an HTML heading when the text identifies a section. These four components install the shared view styles in their document or shadow root on mount and release them on unmount.

## Liquid Glass

Apply the material to the control floating above the artwork. For a group, apply it once to the toolbar around the controls. The library supplies the tint, rim and refraction. Same-origin images can be sampled directly. Each binding cleans up when the element unmounts.

The bindings follow the host’s CSS radius and default to a continuous capsule. Square controls with a full radius stay circular. Override the radius with `{ radius: 18 }` or use `{ cornerStyle: "circular" }` for circular corners. Buttons and links get interactive glass by default. Set `interactive: false` to disable that feedback. The paint layer follows changes in size without clipping the host’s focus indicator.

```tsx
"use client";
import { useRef } from "react";
import { useGlassEffect } from "swiftui-web-engines/react";

export function PlayerBar() {
  const bar = useRef<HTMLElement>(null);
  useGlassEffect(bar);
  return <footer ref={bar} style={{ position: "fixed", bottom: 12, padding: 16 }}>
    <strong>Now Playing</strong>
  </footer>;
}
```

In Vue, import `vGlassEffect` from `swiftui-web-engines/vue` in `<script setup>` and use `<footer v-glass-effect>`. In Svelte 5.32 or later, import `glassEffect` from `swiftui-web-engines/svelte` and `fromAction` from `svelte/attachments`. Define `const glass = fromAction(glassEffect)` and use `<footer {@attach glass}>`. Earlier Svelte 5 versions can use `<footer use:glassEffect>`.

All three accept an optional settings object. For a rounded panel, use `useGlassEffect(bar, { radius: 24 })`, `v-glass-effect="{ radius: 24 }"` or `fromAction(glassEffect, () => ({ radius: 24 }))`. Set `material` to `"regular"` or `"clear"` and `tint` to a number from 0 to 1 to adjust artwork darkening. Use child elements for changing text so framework updates preserve the material layer.

## Stack styles

The layout components are `VStack`, `HStack`, `ZStack`, `LazyVStack`, `Grid` and `Spacer`. Each renders a `div` with inline layout styles. For `ZStack`, `Grid` and `LazyVStack`, include the exported `stackCSS` string once per document or shadow root. It overlays the direct children of a `ZStack`, allows grid cells to shrink and gives lazy rows an estimated height.

Give `<LazyVStack>` a bounded height and pass `items` and `itemKey` to create rows as they approach the viewport. Supply [a React `renderRow` function](lazy-stack.md#react-and-nextjs), [a Vue scoped slot](lazy-stack.md#vue) or [a Svelte snippet](lazy-stack.md#svelte). All three handle variable heights, keyboard navigation and row disposal. Omit `items` and supply ordinary children to keep every row mounted and searchable.

One option is to generate a stylesheet from the installed package and import it in the application's global CSS entry. Regenerate it when the library changes.

```sh
node --input-type=module -e "import { stackCSS } from 'swiftui-web-engines'; process.stdout.write(stackCSS)" > stacks.css
```

## Animate a stack

Set `animation` on the parent to spring its direct children into place after a render. The initial mount is immediate. Insertions and removals fade by default. For another effect, set `transition` on the child. A child with a stable `animationId` can move across DOM replacements. Use unique IDs within the stack and keep the framework’s own list keys too. Without an ID, the stack matches by DOM node.

| Setting | React and Svelte | Vue |
| --- | --- | --- |
| Parent spring | `animation={Animation.snappy()}` | `:animation="Animation.snappy()"` |
| Child identity | `animationId="saved"` | `animation-id="saved"` |
| Child entrance and exit | `transition={Transition.move("bottom")}` | `:transition="Transition.move('bottom')"` |
| Layout changes only | `animation={{ transition: false }}` | `:animation="{ transition: false }"` |

Set the parent’s `animation` to `false` or omit it to disable stack animation. Only changes observed on the stack or its direct children trigger a new measurement. Keep independent transforms inside the animated child. See [transition options and exit behavior](interaction.md#reorder-a-queue-and-update-its-count).

## Navigate between pages

Give `NavigationStack` a definite height. Place shared context providers above it and leave the leading 24 CSS pixels of pushed pages free for swipe-back. Each page has its own scroll container and an opaque background controlled by `--ui-surface`. A covered page keeps its state while a nested destination is open. Popping a destination releases its local state and restores focus to the link when available. Your router owns URLs and browser history.

`NavigationLink` renders a button. Prevent the click’s default action to cancel a push. The default transition slides. Set `navigationTransition="zoom"` (`navigation-transition="zoom"` in Vue) when the link shows the same artwork as the top of the destination. Zoom reads the link’s rendered corners. See [zoom requirements and slide fallback](interaction.md#push-a-detail-page).

Call `useDismiss()` in a component **under** the stack. It returns a function that pops the top page. In the examples below, open Low Tide and toggle the star. The star scales independently of the button press. The parent stack animates the “Saved” label. Use Back or swipe from the leading edge to leave the detail page.

## React and Next.js App Router

Put the example in a client module such as `app/page.tsx`. Create the spring in that module so it stays on the client side of the component boundary. React captures the destination node when the link is activated. Use shared context or a store for data that should keep updating across pages.

```tsx
"use client";

import { useRef, useState } from "react";
import { Spring } from "swiftui-web-engines";
import {
  Animation, Button, HStack, NavigationLink, NavigationStack, Spacer,
  Text, Transition, VStack, useDismiss, useMotion,
} from "swiftui-web-engines/react";

const spring = Spring.snappy();

function Details() {
  const dismiss = useDismiss();
  const [saved, setSaved] = useState(false);
  const star = useRef<HTMLSpanElement>(null);
  useMotion(star, { property: "scale", value: saved ? 1.3 : 1, spring });

  return (
    <VStack alignment="stretch" animation={Animation.snappy()} style={{ padding: 32 }}>
      <Button onClick={() => void dismiss()}>Back</Button>
      <HStack>
        <Text font="headline">Low Tide</Text>
        <Spacer />
        <Button aria-label="Favorite Low Tide" aria-pressed={saved}
                onClick={() => setSaved(s => !s)}>
          <span ref={star} style={{ display: "inline-block" }} aria-hidden="true">
            {saved ? "★" : "☆"}
          </span>
        </Button>
      </HStack>
      {saved && <Text animationId="saved" transition={Transition.scale}>Saved</Text>}
    </VStack>
  );
}

export default function Page() {
  return (
    <NavigationStack style={{ height: "100dvh" }}>
      <NavigationLink destination={<Details />}>Low Tide</NavigationLink>
    </NavigationStack>
  );
}
```

## Vue

Use a component as the destination in `App.vue`. To supply props or several elements, put a `<template #destination>` inside the link instead.

```vue
<script setup>
import { NavigationLink, NavigationStack } from "swiftui-web-engines/vue";
import Details from "./Details.vue";
</script>

<template>
  <NavigationStack style="height: 100dvh">
    <NavigationLink :destination="Details">Low Tide</NavigationLink>
  </NavigationStack>
</template>
```

In `Details.vue`, call `useDismiss()` during setup. Importing `vMotion` in `<script setup>` makes `v-motion` available in the template. Bind numeric props with `:` so Vue passes numbers.

```vue
<script setup>
import { ref } from "vue";
import { Spring } from "swiftui-web-engines";
import {
  Animation, Button, HStack, Spacer, Text, Transition, VStack, useDismiss, vMotion,
} from "swiftui-web-engines/vue";

const dismiss = useDismiss();
const saved = ref(false);
const spring = Spring.snappy();
</script>

<template>
  <VStack alignment="stretch" :animation="Animation.snappy()" style="padding: 32px">
    <Button @click="dismiss">Back</Button>
    <HStack>
      <Text font="headline">Low Tide</Text>
      <Spacer />
      <Button aria-label="Favorite Low Tide" :aria-pressed="saved" @click="saved = !saved">
        <span v-motion="{ property: 'scale', value: saved ? 1.3 : 1, spring }"
              style="display: inline-block" aria-hidden="true">
          {{ saved ? '★' : '☆' }}
        </span>
      </Button>
    </HStack>
    <Text v-if="saved" animation-id="saved" :transition="Transition.scale">Saved</Text>
  </VStack>
</template>
```

## Svelte

Supply the destination as a snippet in `App.svelte`.

```svelte
<script>
  import { NavigationLink, NavigationStack } from "swiftui-web-engines/svelte";
  import Details from "./Details.svelte";
</script>

<NavigationStack style="height: 100dvh">
  <NavigationLink>
    Low Tide
    {#snippet destination()}<Details />{/snippet}
  </NavigationLink>
</NavigationStack>
```

In `Details.svelte`, call `useDismiss()` during component initialization. Svelte 5.32 and later can turn the `motion` action into an attachment with `fromAction`. On earlier Svelte 5 versions, omit the helper and use `use:motion={{ property: "scale", value: saved ? 1.3 : 1, spring }}` on the span.

```svelte
<script>
  import { fromAction } from "svelte/attachments";
  import { Spring } from "swiftui-web-engines";
  import {
    Animation, Button, HStack, Spacer, Text, Transition, VStack, motion, useDismiss,
  } from "swiftui-web-engines/svelte";

  const dismiss = useDismiss();
  let saved = $state(false);
  const spring = Spring.snappy();
  const star = fromAction(motion, () => ({
    property: "scale", value: saved ? 1.3 : 1, spring
  }));
</script>

<VStack alignment="stretch" animation={Animation.snappy()} style="padding: 32px">
  <Button onclick={dismiss}>Back</Button>
  <HStack>
    <Text font="headline">Low Tide</Text>
    <Spacer />
    <Button aria-label="Favorite Low Tide" aria-pressed={saved} onclick={() => saved = !saved}>
      <span {@attach star} style="display: inline-block" aria-hidden="true">
        {saved ? "★" : "☆"}
      </span>
    </Button>
  </HStack>
  {#if saved}
    <Text animationId="saved" transition={Transition.scale}>Saved</Text>
  {/if}
</VStack>
```

## Shared behavior

- Stack spacing defaults to 8 CSS pixels. Use `alignment` on the cross axis, `columns` on a grid, `minLength` on a spacer, and `estimatedRowHeight` on a lazy stack. See [layout](layout.md).
- `Button` defaults to `type="button"` and a pressed scale of 0.96. Set `type="submit"` for form submission or `pressedScale` to 1 to control scale yourself. Supply your own padding, colors and focus styles.
- Each motion binding applies the first client value immediately. Later value changes retarget the spring, preserving velocity. A change to `property`, `epsilon` or `accessibilityReduceMotion` creates a fresh binding. Leave `accessibilityReduceMotion` unset to follow the system. For server rendering, choose an initial target that matches the static layout.
- A binding controls one CSS property. `translateX`, `translateY` and `translateXPercent` all write `translate`. Use nested elements for independent axes. Other channels are `scale`, `rotate` in degrees, `opacity` and `height` in CSS pixels. Keep competing CSS transitions and reactive style writes off the bound property.
