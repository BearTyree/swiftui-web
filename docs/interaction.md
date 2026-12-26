# Motion and gestures

Use [`withAnimation`](#reorder-a-queue-and-update-its-count) for a synchronous layout change. For a framework render, use an [animated stack](adapters.md#animate-a-stack) or capture the layout before the update. Use [`interactiveTransition`](#expand-a-cover-and-let-the-user-interrupt-it) when a gesture drives several layers. Attach DOM bindings after mount and release them before unmounting.

## Keep an inspector open across presentations

Pass an `Inspector` to `NavigationSplitView`. After mounting, give `attachInspector` the same `FullScreenCover` that opens from the thumbnail. The library uses the cover’s progress to move the inspector between columns. This also works when the user reverses a drag.

```ts
import { attachInspector, attachMatchedPresentation } from "swiftui-web-engines";

function bindInspector(
  inspector: HTMLDialogElement, queueButton: HTMLButtonElement, closeQueue: HTMLButtonElement,
  player: HTMLDialogElement, openPlayer: HTMLButtonElement, thumbnail: HTMLElement, artwork: HTMLElement,
) {
  const queue = attachInspector(inspector, {
    owner: player, triggers: [queueButton], closeButton: closeQueue,
  });
  const cover = attachMatchedPresentation(player, {
    trigger: openPlayer, source: thumbnail, destination: artwork,
  });
  return { queue, cover, dispose() { queue.dispose(); cover.dispose(); } };
}
```

The inspector keeps its contents and scroll position during the move. Dismissing the cover leaves the inspector open in the split view. On compact screens the inspector opens as a modal. Give the inspector an ID for `aria-controls`. Call the returned `dispose()` before unmounting either dialog.

## Put a persistent player above the tabs

Build a `TabBar` and give the search tab the `"search"` role. Pass the same scroll view to the accessory and the split view. The accessory stays mounted while it moves between the expanded and inline layouts.

```ts
import {
  NavigationSplitView, State, Tab, TabBar, mountView, tabViewBottomAccessory,
} from "swiftui-web-engines";

function mountLibrary(
  sidebar: HTMLElement, detail: HTMLElement, miniPlayer: HTMLElement,
  icons: { home: Node, library: Node, search: Node },
  showPage: (value: string) => void,
) {
  const selection = new State("home");
  const bar = TabBar({ "aria-label": "Browse" },
    Tab("Home", "home", icons.home),
    Tab("Library", "library", icons.library),
    Tab("Search", "search", icons.search, "search"),
  );
  const toolbar = tabViewBottomAccessory(bar, miniPlayer, {
    scrollView: detail, selection: selection.projectedValue,
    tabBarMinimizeBehavior: "onScrollDown", onSelect: showPage,
  });
  return mountView(document.body, NavigationSplitView({ sidebar, detail, toolbar }));
}
```

At compact widths, scrolling down brings the accessory between the selected tab and Search. Scrolling back up or tapping the selected tab expands the bar. Omit `tabBarMinimizeBehavior` to keep both rows visible. At wider widths the sidebar handles navigation and the accessory stays below the detail view. Call the returned binding’s `dispose()` method when leaving the screen.

## Push a detail page

Give the host a definite height, `position: relative` and `overflow: hidden`. Its root page must already be a direct child. Give each page `position: absolute`, `inset: 0`, an opaque background and `overflow: auto`. Pass a detached detail page from the same document to `push`.

```ts
import { attachNavigationStack } from "swiftui-web-engines";

function bindAlbum(host: HTMLElement, root: HTMLElement, card: HTMLButtonElement,
                   detail: HTMLElement, back: HTMLButtonElement) {
  const stack = attachNavigationStack(host, root);
  function open() {
    if (detail.parentNode) return;
    card.focus({ preventScroll: true });
    void stack.push(detail, { source: card, focus: back });
  }
  function close() { void stack.pop(); }
  card.addEventListener("click", open);
  back.addEventListener("click", close);
  return () => {
    card.removeEventListener("click", open);
    back.removeEventListener("click", close);
    stack.dispose();
  };
}
```

- Supply `source` when the card and the top of the detail page show the same image. Keep the page’s transform origin centered. Zoom reads the card’s four corner radii, or accepts a uniform `sourceRadius` in CSS pixels. Omit `source` for a slide.
- A return falls back to a slide if the card disappears, is outside the page bounds or the detail page has scrolled. Mark a nested detail scroller with `data-navigation-scroll` so its offset counts too.
- Leave 24 CSS pixels at the leading edge free for swipe-back. Set `edgeWidth: 0` in the third argument to `attachNavigationStack` to disable it. Covered pages remain mounted and inert. A pop restores the previous focus target if it’s still connected.
- `onPop(page, reason)` runs when a pop commits, before removal. The reason is `"gesture"` or `"programmatic"`. Your app owns URLs and browser history. See also [navigation in React, Vue and Svelte](adapters.md#navigate-between-pages).

## Reorder a queue and update its count

Give each row a stable, unique `animationId` in a DOM builder or `data-animation-id` in HTML. The new order takes effect immediately. Rows with matching IDs spring into place, even when their DOM nodes were replaced. New and removed keyed rows fade by default.

```ts
import { Animation, contentTransition, Transition, withAnimation } from "swiftui-web-engines";

async function playNext(queue: HTMLElement, row: HTMLElement, count: HTMLElement) {
  row.dataset.transition = Transition.move("leading");
  const moved = withAnimation(queue, () => { queue.prepend(row); }, Animation.snappy());
  const counted = contentTransition(count, queue.childElementCount);
  await Promise.all([moved, counted]);
}
```

- Set a view’s `transition` or `data-transition` to `Transition.opacity`, `Transition.scale`, `Transition.move(edge)` or `Transition.identity`. A move travels one view length from `"top"`, `"bottom"`, `"leading"` or `"trailing"` and fades. Leading and trailing follow writing direction. Identity skips that view’s entrance and exit.
- Pass `{ ...Animation.smooth(), transition: Transition.scale }` as the third argument for a group default. Per-view choices win. Use `transition: false` to animate only layout and staged scalar changes. `Animation.snappy()`, `Animation.smooth()` and `Animation.bouncy()` accept spring presets such as `{ duration: 0.4 }` in seconds.
- By default the container collects descendants with either marker. Empty IDs match by node identity. Use `scope: "children"` for all direct children, including unmarked ones. Passing an iterable of elements tracks just those nodes by identity for layout changes. Use untransformed HTML boxes and put independent effects on inner elements.
- The app removes the original row immediately. An inert copy animates out, hidden from assistive technology. Live media, canvas, custom elements and glass renderer layers are omitted. Keep the representation simple or skip the exit if those details matter.
- Create `badgeOpacity` with `attachMotion`. Use `withAnimation(queue, ({ set }) => set(badgeOpacity, 1))` to stage a scalar target. The last target per binding wins.

Finish DOM changes synchronously in the `withAnimation` callback. For a deferred render, take a snapshot with `const before = captureAnimation(queue)` before requesting the change. Call `before.commit()` once the new DOM is in place and before the browser paints it. Repeated commits share one result. Call `before.cancel()` if the render is abandoned or the view unmounts. Cancellation releases the DOM effects and leaves the app’s changes in place. The returned promise reports `"finished"` on completion. Check the result before running follow-up work because a new change can interrupt playback.

## Change a label or symbol

`contentTransition(label, value)` replaces the contents of a **text-only** element. Numbers roll and strings fade. Pass `{ type: "numericText" }` for a formatted time like `"2:07"`, or `{ type: "slide", direction: "down" }` for a title. The outgoing text is hidden from assistive technology.

Use `symbolTransition` on a control that contains a `SymbolImage` as a direct child. Pass a fresh drawing each time. This example keeps the button mounted and updates its accessible name with the playback state.

```ts
import { SymbolImage, symbolTransition } from "swiftui-web-engines";

function showPlayback(button: HTMLButtonElement, playing: boolean) {
  button.setAttribute("aria-label", playing ? "Pause" : "Play");
  const d = playing ? "M8 5v14 M16 5v14" : "M6 4l13 8-13 8z";
  return symbolTransition(button, SymbolImage([{ shape: "path", attributes: { d } }]));
}
```

`SymbolImage` draws paths, circles and rectangles on a 24 × 24 grid. The default size is 22 CSS pixels. The optional third argument names a standalone image. Leave it out for a decorative symbol in a labelled control. The first drawing appears immediately. The default `"replace"` transition crossfades and scales a changed drawing. Pass `{ type: "opacity" }` for a fade alone. Sibling labels remain mounted. Repeating the same drawing updates its size and accessibility attributes without replaying the effect.

## Present a full-screen player

Use a closed, full-viewport native dialog with a transparent background and backdrop. Keep the small source image in an external trigger button and the large destination in the dialog. Leave the destination’s ancestors stationary. Put the other layers in separate branches of the dialog. Siblings of the destination work well.

```ts
import { attachMatchedPresentation } from "swiftui-web-engines";

function makePlayer(dialog: HTMLDialogElement, trigger: HTMLButtonElement,
                    source: HTMLElement, destination: HTMLElement, background: HTMLElement,
                    controls: HTMLElement, close: HTMLButtonElement) {
  const player = attachMatchedPresentation(dialog, {
    source, destination, trigger,
    layers: { background, content: controls, overlay: close, distance: 72 },
  });
  function dismiss() { void player.dismiss(); }
  close.addEventListener("click", dismiss);
  return {
    player,
    dispose() { close.removeEventListener("click", dismiss); player.dispose(); },
  };
}
```

- The background fades in first. Content rises from below and fades in later. The overlay follows that fade without moving. Each accepts an element or an iterable of elements. The default content travel is 95 CSS pixels. Use separate wrappers for independent opacity or `translate` changes.
- The same progress drives every layer through a reversal. `onProgress(p)` runs after the layer updates with 0 for closed and 1 for open. Reduced motion suppresses the content’s vertical offset.
- Click or swipe up on the trigger to open. Drag down or press Escape to dismiss. Use `touch-action: none` on the trigger and destination, `pan-x pinch-zoom` on vertical drag areas and `data-gesture-ignore` on unrelated scrollers.
- The presentation reads each endpoint’s four corner radii from its attached shape or CSS and remeasures on resize. Override either endpoint with a uniform `sourceRadius` or `radius` in visible CSS pixels.

For a standalone entrance, import `appear` and call `notice.hidden = false` followed by `void appear(notice)` before paint. The view fades in and rises 12 CSS pixels from its existing offset. Pass `{ distance: 0 }` to fade in place. Replaying interrupts the previous entrance.

## Lift focused artwork

Use `focusLift` on a button's artwork wrapper. Keep the caption alongside the wrapper so focus leaves the text and button bounds in place. A single positioned child clips the highlight to its continuous corners while the wrapper casts a shadow.

```ts
import { Button, Group, Image, Text, focusLift, mountView } from "swiftui-web-engines";

const face = Group({ cornerRadius: 16, style: "position:absolute;inset:0;overflow:hidden" },
  Image({ src: "/cover.jpg", alt: "", style: "width:100%;height:100%;object-fit:cover" }));
const cover = focusLift(Group({ style: "position:relative;width:240px;aspect-ratio:16/9" }, face),
  { glassEdge: true });
const card = Button({ cornerRadius: 0, style: "flex-direction:column;gap:12px" }, cover, Text("Preview"));
const screen = mountView(document.body, card);
```

Keyboard focus raises the artwork. For persistent selection, set `aria-current` on each button to `"true"` or `"false"`. Without a current or selected state, hovering raises the artwork. The tilt and highlight share a spring that follows the pointer and settles back to center on exit. Reduce Motion keeps the lighting and shadow. Use `--ui-lift-scale` and `--ui-lift-offset` to fit the spacing in your layout.

The optional `glassEdge` adds a reflection along the continuous contour and a soft exterior shadow. It leaves the center clear. Omit the option for the plain lift. Set `--ui-lift-intensity` from 0 to 1 on the artwork wrapper to soften the reflection, shadow and tilt together. The default is 1. The scale and spring timing stay independent.

For a fine inset edge without a shadow, apply `artworkEdge` to the container around an image. It follows the container’s corner radii and color scheme as the view resizes. You can use it on its own or inside a plain `focusLift`.

```ts
import { Group, Image, artworkEdge } from "swiftui-web-engines";

const cover = artworkEdge(Group({ cornerRadius: 8 },
  Image({ src: "/cover.jpg", alt: "Low Tide", style: "display:block;width:100%" })));
```

## Compact playback controls

Use `Slider({ thumbVisibility: "onInteraction", "aria-label": "Playback position" }, seek)` to show the thumb during hover, keyboard focus and dragging. The track stays visible and the native range input keeps its hit area. The default is `"always"`.

## Page through artwork

Use `attachPaging` for input and `attachPagerMotion` for the track’s spring. Clip the viewport with `overflow: hidden` and give it `touch-action: pan-y pinch-zoom` and `user-select: none`. For this looping example, put three equal pages in a viewport-wide track styled `display: flex`, `position: relative` and `left: -100%`. Give each page `flex: 0 0 100%`. The middle page is the selection.

```ts
import { attachPagerMotion, attachPaging } from "swiftui-web-engines";

function bindGallery(viewport: HTMLElement, track: HTMLElement,
                     previous: HTMLButtonElement, next: HTMLButtonElement) {
  function markCurrent() {
    Array.from(track.children).forEach((page, index) => {
      page.toggleAttribute("inert", index !== 1);
    });
  }
  markCurrent();
  const pager = attachPagerMotion(track, {
    onStep(direction) {
      if (direction === 1) track.append(track.firstElementChild!);
      else track.prepend(track.lastElementChild!);
      markCurrent();
    },
  });
  const input = attachPaging(viewport, pager);
  function forward() { void pager.step(1); }
  function backward() { void pager.step(-1); }
  next.addEventListener("click", forward);
  previous.addEventListener("click", backward);
  return () => {
    next.removeEventListener("click", forward);
    previous.removeEventListener("click", backward);
    input.dispose();
    pager.dispose();
  };
}
```

Keep Previous and Next outside the track for keyboard and click access. For larger collections, update the selection and render its two neighbors **synchronously** in `onStep`. The spring starts with the newly selected page at its current screen position. A new drag can interrupt it. Use `pager.step(1, update)` to supply a one-time render callback for a jump to a specific page. Call `input.cancel()` and `pager.reset()` to abandon an active preview and center the current page immediately.

Inside a matched presentation, pass `paging: pager` to `attachMatchedPresentation` and skip the standalone `attachPaging` call. Keep the track inside the matched destination. The gesture locks to horizontal paging or vertical dismissal. Dispose the presentation and the pager separately.

For custom motion, supply `{ onDrag, onRelease }` to either paging API. Leftward motion is positive. `onDrag` receives a fraction from −1 to 1. `onRelease` receives a direction of −1, 0 or 1 and velocity in viewport widths per second. Zero returns to the current page. Horizontal wheel events less than 160 ms apart count as one stroke. Use `data-paging-ignore` for independent scrollers. Standalone `wheelOnly: true` lets another coordinator forward horizontal samples to the binding’s `onPan` and `onPanEnd`.

For an overflowing row of buttons, `const detach = attachScrollDrag(row)` enables mouse dragging while retaining touch scrolling, native clicks and CSS snap points. Call `detach()` before removing the row.

## Expand a cover and let the user interrupt it

Use a thumbnail as the measuring anchor and draw the large cover at its final layout position. Keep both boxes in layout. To show one copy, give the thumbnail `visibility: hidden`. Keep the cover's ancestors stationary and unscaled. Use a separate, visible drag surface with `touch-action: pan-x pinch-zoom` and `user-select: none`.

```ts
import {
  attachGestureCoordinator, interactiveTransition, matchedGeometryEffect, Spring
} from "swiftui-web-engines";

function bindCover(thumb: HTMLElement, cover: HTMLElement, grip: HTMLElement) {
  const geometry = matchedGeometryEffect(cover, thumb);
  const progress = interactiveTransition(geometry.set, {
    spring: Spring.smooth({ duration: 0.4 })
  });

  // Upward travel of 280 CSS pixels covers the full range.
  const travel = 280;
  let origin: number | undefined;
  let target = 0;
  function settle(next: 0 | 1, velocity?: number) {
    target = next;
    return progress.animate(next, velocity === undefined ? {} : { initialVelocity: velocity });
  }
  const drag = attachGestureCoordinator(grip, {
    axis: "vertical", minimumDistance: 0,
    onPan({ translation, velocity }) {
      origin ??= progress.value;
      const p = Math.max(0, Math.min(1, origin - translation.y / travel));
      progress.set(p, -velocity.y / travel);
    },
    onPanEnd({ predictedEndTranslation, velocity }) {
      const projected = (origin ?? progress.value) - predictedEndTranslation.y / travel;
      origin = undefined;
      void settle(projected >= 0.5 ? 1 : 0, Math.max(-3, Math.min(3, -velocity.y / travel)));
    },
    onCancel() {
      origin = undefined;
      void progress.animate(target, { initialVelocity: 0 });
    }
  });

  return {
    expand: () => settle(1), collapse: () => settle(0),
    refresh: geometry.refresh,
    dispose() { drag.dispose(); progress.dispose(); geometry.dispose(); }
  };
}
```

Wire `expand` and `collapse` to native buttons for keyboard and pointer access. Call `refresh()` after a resize, scroll or view change moves either endpoint. The effect controls the destination's transform, origin, transform box, corner radii and clip while moving. It scales the two axes independently, so use the same aspect ratio for cover art at both ends.

`interactiveTransition` calls its callback immediately and on each frame while settling. The value can overshoot, so clamp opacity separately. `animate` inherits velocity in units per second. `stop()` clears momentum. Check for a `"finished"` result before removing views because another gesture can yield `"interrupted"` or teardown can yield `"disposed"`. The engine follows reduced motion during playback and keeps direct manipulation available.

### Gesture ownership

- Choose `axis: "both"` to get the dominant axis on each recognized pan. Use a positive `minimumDistance` to distinguish taps and holds. `onLongPress` defaults to a 0.5 second hold. A two-touch pinch can cancel a recognized pan or hold. `onPinch` receives relative scale and the midpoint in client coordinates.
- Descendant buttons, links, form fields and `data-gesture-ignore` regions keep their interactions. Mark a nested scroller with `data-gesture-scroll` to give native scrolling priority while it has room.
- For continuous transfer within one drag, reserve that axis with CSS and opt into `data-gesture-scroll="manual"`. This trades native momentum for direct scrolling followed by panning. Reserve `touch-action: none` for dedicated controls such as a custom pinch surface.

## Resize a sheet

Use a full-size transparent `<dialog>` with transparent `::backdrop`. Inside, place a dimming backdrop and a bottom-aligned panel as siblings. Give the panel `box-sizing: border-box; display: flex; flex-direction: column`, the handle `touch-action: none`, and the scrollable child `min-height: 0; overflow: auto`.

```ts
import { attachSheet } from "swiftui-web-engines";

function bindQueue(dialog: HTMLDialogElement, panel: HTMLElement,
                   backdrop: HTMLElement, handle: HTMLElement, scrollView: HTMLElement) {
  return attachSheet(dialog, {
    panel, backdrop, handle, scrollView,
    presentationDetents: [{ height: 168 }, "medium", { fraction: 0.9 }],
    initialDetent: "medium"
  });
}
```

Call `present()`, `selectDetent({ fraction: 0.9 })` or `dismiss()` from buttons. Use `dispose()` on unmount. Medium is half the dialog height and large is the full height. Supply a labelled, focusable handle for Up, Down, Home and End, plus a close button. Drags starting inside a scrolled list stay with the list. From the top, an upward drag can expand the panel and spend the remaining movement on the list.

## Fade in a compact title

For a sticky toolbar that adds a blurred edge as content scrolls underneath it, use the DOM modifier `scrollEdgeEffect`. The nearest enclosing `ScrollView` or `LazyVStack` supplies the offset. It falls back to the document. Give the scroller a bounded height.

```ts
import { mountView, ScrollView, scrollEdgeEffect, Text, Toolbar } from "swiftui-web-engines";

function mountSongs(parent: HTMLElement, songs: HTMLElement) {
  const header = scrollEdgeEffect(Toolbar({ glass: false }, Text({ font: "headline" }, "Songs")));
  return mountView(parent, ScrollView({ style: "height: 70vh" }, header, songs));
}
```

`mountView` installs the styles and releases the effect when you call the returned `dispose()`. For a custom scroller, use `attachScrollEdgeEffect(header, scroller, { end: 68 })` with the shared view styles. The binding exposes progress as `--ui-scroll-progress`. For direct control of the title, use `attachScrollEffect`.

```ts
import { attachScrollEffect } from "swiftui-web-engines";

function bindCompactTitle(scroller: HTMLElement, title: HTMLElement) {
  return attachScrollEffect(scroller, ({ progress }) => {
    title.style.opacity = String(progress);
  }, { start: 24, end: 88 });
}
```

The callback gets clamped progress, raw vertical offset, signed overscroll and velocity in CSS pixels per second. Overscroll depends on browser behavior. Call `refresh()` after content changes and `dispose()` on teardown. For parallax or stretching, check the user's reduced motion preference in the callback.

## Page a vertical ScrollView

Use `attachScrollPager` on the vertical scroll element when sections have different heights. Pass the measured scroll offsets in ascending order, starting with zero. Leave enough space after the last section to reach the final offset.

```js
const pager = attachScrollPager(viewport, {
  offsets: [0, ...sections.map(section => section.offsetTop - pinnedHeight)],
  onChange: index => selectPage(index),
  onUpdate: (position, y) => paintProgress(position, y),
});
next.onclick = () => pager.goTo(pager.page + 1);
```

Wheel, trackpad, touch and assistive scrolling keep their native distance and momentum. After scrolling stops, the view settles to the closest measured offset. A new gesture interrupts the spring at its current position. A small nudge can return to the same page.

During scrolling, `onChange` reports the nearest page when it changes. For explicit `goTo` calls, it reports the destination immediately. Use `onUpdate` for fractional progress. The `isAnimating` flag covers active scrolling, the pause before snapping and the spring.

Horizontal gestures pass through to nested rows. If floating controls sit outside the scroller, pass their common parent as `wheelArea`. Use `data-paging-ignore` on independently scrolling panels. Reduced Motion skips programmed travel. Avoid CSS scroll snapping on the same axis. On layout changes, call `pager.dispose()` and bind again with the new offsets and the matching `initialPage`.
