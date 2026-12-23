# Layout, text and safe areas

Use CSS stacks for live views. Use the size planner when you already have measurements and need frames before drawing, for example on a canvas. Style helpers and the planner can run during server rendering. Attach observers and DOM bindings after mount.

## Build a track row

Use a vertical stack to keep the title and artist together. Leading alignment follows the writing direction. The label styles scale with their environment.

```ts
import { Button, HStack, Image, mountView, Text, VStack } from "swiftui-web-engines";

function showTrack(parent: HTMLElement, play: () => void) {
  const row = HStack({ spacing: 12 },
    Image({ src: "/cover.jpg", alt: "", width: 48, height: 48, cornerRadius: 8 }),
    VStack({ alignment: "leading", spacing: 2, style: "flex:1" },
      Text({ font: "headline" }, "Low Tide"),
      Text({ font: "subheadline" }, "Lyra Vale")),
    Button("Play", play));
  return mountView(parent, row);
}
```

Call the returned screen’s `dispose()` on unmount. To animate rows as tracks change, give their parent stack an `animation` and each row a stable `animationId`. See [stack animation in React, Vue and Svelte](adapters.md#animate-a-stack) or [queue updates in a DOM view](interaction.md#reorder-a-queue-and-update-its-count).

## Bind an existing layout

For an existing row, pass the artwork’s parent, the two-line label group, an empty spacer and the text elements. The spacer consumes extra horizontal space before the trailing button.

```ts
import { attachStack, Font, fontStyle } from "swiftui-web-engines";

function bindTrack(row: HTMLElement, labels: HTMLElement, spacer: HTMLElement,
                   title: HTMLElement, artist: HTMLElement) {
  const releaseRow = attachStack(row, "HStack", { spacing: 12 });
  const releaseLabels = attachStack(labels, "VStack", { alignment: "leading", spacing: 2 });
  const releaseSpace = attachStack(spacer, "Spacer", { minLength: 4 });
  Object.assign(title.style, fontStyle(Font.headline));
  Object.assign(artist.style, fontStyle(Font.subheadline));
  return () => { releaseSpace(); releaseLabels(); releaseRow(); };
}
```

`attachStack` returns a function that restores the previous stack styles. Call it before changing the kind or moving a host between shadow roots. The font styles above remain on the labels.

| Kind | Use |
| --- | --- |
| `HStack`, `VStack` | Arrange items in one row or column. Alignment applies across the stack. Spacing defaults to 8 CSS pixels. |
| `Spacer` | Grow along the parent flex axis. Set `minLength` for a lower bound. |
| `ZStack` | Place direct child elements in one grid cell. Later elements normally paint on top. |
| `Grid` | Set `columns` to a positive integer for equal-width columns. The default is two. |
| `LazyVStack` | Pass `items` to create rows near the viewport. Prebuilt children stay mounted and searchable with `content-visibility: auto`. |

For a custom renderer, put `data-stack="Grid"` on the host and apply `stackStyle("Grid", { columns: 3 })` as a style object, or `stackStyleText` for inline CSS text. Include the exported `stackCSS` rules once per document or shadow root for Grid, ZStack and LazyVStack. The vanilla binding installs them automatically.

## Build fewer rows

Give `LazyVStack` a bounded height and pass `items`. In a DOM view, supply `key` and `renderRow`. In [React, Vue or Svelte](lazy-stack.md#render-framework-components), supply `itemKey` and a row renderer, scoped slot or snippet. The stack creates visible rows and a buffer on either side. A focused row stays mounted when it scrolls offscreen.

Set `estimatedRowHeight` near the typical row height. The stack measures live rows and keeps the first visible item anchored as measurements change. Store edits and selections by key because offscreen rows can be disposed. The [lazy row guide](lazy-stack.md) covers updates, keyboard navigation and framework rendering.

## Plan frames from measured sizes

```ts
import { layoutStack, ProposedViewSize } from "swiftui-web-engines";

const plan = layoutStack("HStack", [
  { width: 48, height: 48 },
  { width: 120, height: 40 },
  { spacer: true },
  { width: 44, height: 44 }
], new ProposedViewSize({ width: 320 }), { spacing: 8 });
// plan.height is 48. The spacer gets 84 px. The button starts at x = 276.
```

Each frame has `x`, `y`, `width` and `height` in CSS pixels. The planner preserves input order. Set `layoutDirection: "rightToLeft"` to mirror horizontal coordinates or provide `firstTextBaseline` on each text item and use the corresponding row alignment.

A missing or infinite axis uses the intrinsic size. Measured child sizes and spacer minima can exceed a finite proposal. Extra space goes equally to spacers. The planner covers linear stacks. Leave DOM measurement, line wrapping and flex compression to the browser.

## Size and measure text

Mounted DOM views start with the body font. `Text({ as: "h1" }, "Library")` creates a heading with the large title style. The six heading levels use `largeTitle`, `title`, `title2`, `title3`, `headline` and `subheadline`, respectively. An explicit `font` changes the style while preserving the element’s semantics. For example, `Text({ as: "h2", font: "headline" }, "Up Next")` keeps a level-two heading. The [framework Text components](adapters.md#bars-and-text) render spans and take the same named styles.

`fontStyle` returns a camel-case CSS object. Presets include `Font.largeTitle`, `Font.body` and `Font.caption`. Use `Font.system(18, 24, "semibold")` for a custom size and line height. The presets scale with the browser root font size and inherited `--ui-font-scale`. Set the latter through `applyEnvironment` or `observeEnvironment`. Passing `dynamicTypeSize` to the style helper fixes the category for that label. Categories are app settings with web scale factors.

For repeated line measurements, install the optional peer with `npm install @chenglou/pretext@^1`. Import the helper from the dedicated subpath. It requires Canvas.

```ts
import { Font, fontStyle } from "swiftui-web-engines";
import { prepareText } from "swiftui-web-engines/pretext";

async function measureTitle(label: HTMLElement, text: string) {
  const options = { dynamicTypeSize: "xLarge", weight: "semibold" } as const;
  label.textContent = text;
  Object.assign(label.style, fontStyle(Font.title2, options), { overflowWrap: "break-word" });
  await document.fonts.ready;
  const prepared = prepareText(text, Font.title2, {
    ...options, rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize)
  });
  return { narrow: prepared.measure(180), wide: prepared.lines(320) };
}
```

Pass positive content widths excluding padding and borders. `measure` gives line count, widest line and total height. `lines` returns individual lines. Match font, spacing, whitespace and wrapping rules. Prepare again when text, font or scale changes. The browser's Canvas API cannot request tabular digits here. Check final line breaks in the rendered view.

## Keep controls above the bottom edge

For edge-to-edge views include `viewport-fit=cover` in the viewport meta tag. Apply safe-area variables to the footer or an ancestor.

```ts
import { attachGeometryReader, attachSafeArea } from "swiftui-web-engines";

function bindFooter(footer: HTMLElement) {
  const releaseInsets = attachSafeArea(footer);
  const reader = attachGeometryReader(footer, ({ size }) => {
    footer.toggleAttribute("data-compact", size.width < 480);
  });
  return () => { reader.dispose(); releaseInsets(); };
}
```

```css
footer {
  padding-bottom: max(12px, var(--ui-safe-bottom, 0px), var(--ui-bottom-obstruction, 0px));
}
```

The four `--ui-safe-*` variables use physical edges. Bottom obstruction estimates occlusion from the visual viewport at normal zoom. It cannot detect a floating keyboard. Taking the maximum avoids double-counting the bottom inset.

The reader reports the visual border box in viewport coordinates, logical safe-area overlaps for that element and viewport bottom obstruction. It measures immediately and coalesces scroll and resize work. Call `reader.refresh()` after transform-only changes or sibling layout shifts. Avoid changing the measured dimension in response to its own threshold.
