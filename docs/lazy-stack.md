# Create rows as they scroll into view

Pass `items` to `LazyVStack` when a list has thousands of entries or each row does expensive work. The stack indexes the keys and creates the visible rows, a small buffer on either side and one focused row if focus moves offscreen. Jump to [React and Next.js](#react-and-nextjs), [Vue](#vue) or [Svelte](#svelte).

If browser Find needs to search every row, supply ordinary children to the framework stack or use `attachStack(host, "LazyVStack")` with existing elements. The browser can skip offscreen layout and paint while all children stay mounted.

## Mount a DOM view

Give the stack a bounded height and a useful accessible name. This example defers button construction until `mountView` attaches the stack. Disposing the screen releases the stack and all active rows.

```ts
import { Button, LazyVStack, mountView } from "swiftui-web-engines";

const tracks = Array.from({ length: 50_000 }, (_, id) => ({ id, title: "Track " + (id + 1) }));
const playlist = LazyVStack({
  items: tracks,
  key: track => track.id,
  estimatedRowHeight: 48,
  spacing: 4,
  renderRow: track => Button({
    style: "width:100%;min-height:48px",
    action: () => console.log(track.title),
  }, track.title),
}, { style: "height:60vh", "aria-label": "Tracks" });

const screen = mountView(document.body, playlist);
// When leaving this screen, call screen.dispose().
```

## Update, scroll and focus

Attach directly to an empty `ScrollView` when the data changes or controls elsewhere in the app need to navigate by key. This works inside another scroll view. The stack scrolls its own viewport.

```ts
import { attachLazyVStack, Button, mountView, ScrollView } from "swiftui-web-engines";

type Track = { id: number; title: string };

function showTracks(parent: HTMLElement, tracks: Track[], play: (id: number) => void) {
  const viewport = ScrollView({ style: "height:360px", "aria-label": "Tracks" });
  const screen = mountView(parent, viewport);
  const stack = attachLazyVStack(viewport, {
    items: tracks,
    key: track => track.id,
    renderRow: track => Button(track.title, () => play(track.id)),
    overscan: 4,
  });

  return {
    update: (next: Track[]) => stack.setItems(next),
    reveal: (id: number) => stack.scrollTo(id, "center"),
    focus: (id: number) => stack.focus(id),
    dispose() {
      stack.dispose();
      screen.dispose();
    },
  };
}
```

- Supply unique string or finite number keys. The stack uses `Object.is` to keep a visible row when the same item moves. Replace a changed item with a new value and call `setItems` with the full list. A new value under an existing key rebuilds that row.
- The default estimate is 44 CSS pixels per row, with an 8 px gap and 3 extra rows on either side. Choose an estimate close to the common row height, excluding the gap. Variable heights are measured as the rows mount and resize. The stack adjusts the scroll offset to keep the first visible key in place when rows above it change.
- Use a positive row height. An empty row reserves its estimate until content arrives. Keep vertical padding inside the rows or on a surrounding element. The total estimated height must fit the browser's scrollable range.
- `scrollTo(key)` uses the nearest edge to reveal the row. Pass `"start"`, `"center"`, or `"end"` to choose an alignment. `focus(key)` also moves focus to the first control or the row itself. Both return `false` for missing keys or a hidden viewport.
- Use Up, Down, Home and End from the viewport, a row, a button or a link. Text fields and sliders retain their native key handling. Rows expose the full list size and their original position to assistive technology.
- Offscreen rows are removed. Keep durable state, such as edits and selections, in the model under the item key. Return `{ element, dispose() { … } }` from the factory to release per-row listeners, subscriptions or framework components. Call the binding's `dispose()` before discarding its host.

## Render framework components

Use the framework’s own `LazyVStack` with `items` and `itemKey`. The adapter mounts each live row with access to the surrounding context and releases it when it leaves the buffer. The server renders the empty viewport. Rows appear after the browser can measure it. Include [the shared stack styles](adapters.md#stack-styles) once.

Each example lets you select a track from 50,000. Selection lives in the parent so it survives scrolling away and back. The 240-pixel viewport fits five 48-pixel rows. With no gap and `overscan` set to two, the initial view needs seven rows.

### React and Next.js

Pass a function returning JSX to `renderRow`. In the Next.js App Router, define the callback inside a client module.

```tsx
"use client";

import { useState } from "react";
import { Button, LazyVStack } from "swiftui-web-engines/react";

const tracks = Array.from({ length: 50_000 }, (_, id) => ({ id, title: "Track " + (id + 1) }));
const itemKey = (track: { id: number }) => track.id;

export function Playlist() {
  const [selected, select] = useState(-1);
  return (
    <LazyVStack items={tracks} itemKey={itemKey} style={{ height: 240 }} aria-label="Tracks"
      estimatedRowHeight={48} spacing={0} overscan={2}
      renderRow={track => (
        <Button style={{ height: 48 }} aria-pressed={selected === track.id}
                onClick={() => select(track.id)}>
          {track.title} <span aria-hidden="true">{selected === track.id ? "✓" : ""}</span>
        </Button>
      )} />
  );
}
```

### Vue

Destructure `item` from the default scoped slot. The stack calls the slot once for each live row.

```vue
<script setup>
import { ref } from "vue";
import { Button, LazyVStack } from "swiftui-web-engines/vue";

const tracks = Array.from({ length: 50_000 }, (_, id) => ({ id, title: "Track " + (id + 1) }));
const itemKey = track => track.id;
const selected = ref(-1);
</script>

<template>
  <LazyVStack :items="tracks" :item-key="itemKey" style="height:240px" aria-label="Tracks"
              :estimated-row-height="48" :spacing="0" :overscan="2" v-slot="{ item }">
    <Button style="height:48px" :aria-pressed="selected === item.id" @click="selected = item.id">
      {{ item.title }} <span aria-hidden="true">{{ selected === item.id ? "✓" : "" }}</span>
    </Button>
  </LazyVStack>
</template>
```

### Svelte

Define a `renderRow` snippet inside the stack. Svelte 5 passes it as a prop.

```svelte
<script>
  import { Button, LazyVStack } from "swiftui-web-engines/svelte";

  const tracks = Array.from({ length: 50_000 }, (_, id) => ({ id, title: "Track " + (id + 1) }));
  const itemKey = track => track.id;
  let selected = $state(-1);
</script>

<LazyVStack items={tracks} {itemKey} style="height:240px" aria-label="Tracks"
            estimatedRowHeight={48} spacing={0} overscan={2}>
  {#snippet renderRow(track)}
    <Button style="height:48px" aria-pressed={selected === track.id} onclick={() => selected = track.id}>
      {track.title} <span aria-hidden="true">{selected === track.id ? "✓" : ""}</span>
    </Button>
  {/snippet}
</LazyVStack>
```

When the list changes, pass an updated array and keep keys stable. Replace changed items and reuse unchanged objects to retain their mounted row state. For direct control over `scrollTo` and `focus`, use [the DOM binding](#update-scroll-and-focus).
