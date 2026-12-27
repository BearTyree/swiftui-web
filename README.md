# SwiftUI Web

Build iOS-style interfaces with spring animations, continuous corners, gesture-driven navigation and refractive glass. The TypeScript core runs without a framework. Optional adapters support React, Next.js, Vue and Svelte. This is an independent project.

## [Live demos](https://swiftui-web.pages.dev/)

| [Faxflix](https://swiftui-web.pages.dev/faxflix/) | [Coda](https://swiftui-web.pages.dev/coda/) |
| --- | --- |
| [![Faxflix movie and TV browser](examples/gallery/faxflix.jpg)](https://swiftui-web.pages.dev/faxflix/) | [![Coda music player](examples/gallery/coda.jpg)](https://swiftui-web.pages.dev/coda/) |
| Browse movies, search by actor and explore TV seasons. Playback is simulated. | Drag the artwork to minimize Now Playing. Open Up Next and reorder tracks. |

| [Vista](https://swiftui-web.pages.dev/vista/) | [Parks](https://swiftui-web.pages.dev/parks/) | [Spring Lab](https://swiftui-web.pages.dev/lab/) |
| --- | --- | --- |
| [![Vista photo gallery](examples/gallery/vista.jpg)](https://swiftui-web.pages.dev/vista/) | [![Parks travel guide](examples/gallery/parks.jpg)](https://swiftui-web.pages.dev/parks/) | [![Spring Lab motion controls](examples/gallery/lab.jpg)](https://swiftui-web.pages.dev/lab/) |
| Swipe through landscapes beneath the glass controls. | Try interactive back navigation, search and favorites. | Adjust the bounce and interrupt a spring in flight. |

[Film and TV credits](https://swiftui-web.pages.dev/faxflix/credits.html) · [Photo credits and licenses](examples/parks/PHOTOS.md) · [Park sources](examples/parks/SOURCES.md)

## Guides

- [Motion and gestures](docs/interaction.md) covers animation transactions, interactive presentation, gestures, paging and resizable sheets.
- [Layout and typography](docs/layout.md) covers stacks, size proposals, semantic fonts, text measurement and safe areas.
- [Lazy rows](docs/lazy-stack.md) shows how to build a long list in the DOM, React, Vue or Svelte and keep focus as rows scroll out of view.
- [Framework adapters](docs/adapters.md) shows how to install the local package and use its components in React, Next.js, Vue and Svelte.

## Continuous corners

Mounted views use continuous G² corners wherever they have a radius. Buttons start at 12 CSS pixels. A stack or image starts square and picks up either `cornerRadius` or a CSS `border-radius`, including different radii on each corner.

```ts
import { Button, HStack, Image, mountView } from "swiftui-web-engines";

const row = HStack({ spacing: 12 },
  Image({ src: "/cover.jpg", alt: "", width: 56, height: 56, cornerRadius: 10 }),
  Button("Play", play)
);
const screen = mountView(document.body, row);
row.append(Button("Save", save));
// Call screen.dispose() when leaving this screen.
```

The mounted hierarchy follows insertions, resizing, state changes and CSS radius transitions. Views added later receive the same shape and material modifiers. A rounded inline label becomes an inline block so the browser can clip it as a single badge. Keyboard focus indicators and exterior shadows keep their space. [React, Vue and Svelte components](docs/adapters.md#continuous-corners) use the same engine after hydration.

A full radius on a rectangle produces a continuous capsule. On a square it preserves a circle. Set `cornerStyle: "continuous"` to smooth a fully rounded square too, or `cornerStyle: "circular"` for ordinary corner arcs. A zero radius keeps a view square. An explicit `clipShape` takes precedence. Unrelated HTML is left alone.

## Animate changes to a stack

Set `animation` on the stack that owns the layout. In this example, showing the artist moves the button down while the new label slides in. Tap again during the move to reverse it.

```ts
import { Animation, Button, mountView, Text, Transition, VStack } from "swiftui-web-engines";

const artist = Text({
  font: "subheadline", animationId: "artist", transition: Transition.move("top"),
}, "Lyra Vale");
const toggle = Button("Show artist", () => {
  if (artist.isConnected) artist.remove();
  else toggle.before(artist);
  toggle.textContent = artist.isConnected ? "Hide artist" : "Show artist";
});
const stack = VStack({ animation: Animation.snappy() },
  Text({ font: "headline" }, "Low Tide"), toggle);
const screen = mountView(document.body, stack);
// Call screen.dispose() on unmount.
```

The first layout appears immediately. Subsequent changes animate direct children and respect Reduce Motion. A stable `animationId` lets an item keep its place in the animation across DOM replacements. See [the framework syntax](docs/adapters.md#animate-a-stack) or [use a transaction](docs/interaction.md#reorder-a-queue-and-update-its-count) to coordinate a synchronous update. Exits use inert copies that omit live media, canvas and custom elements.

## Automatic Liquid Glass

`Toolbar` and `TabBar` apply regular glass automatically. Set `glass: false` for a plain layout wrapper or use [a fading scroll edge](docs/interaction.md#fade-in-a-compact-title) on a sticky toolbar. For other views, wrap the control in `glassEffect`. The material tracks scrolling, resizing, Reduce Transparency, Increase Contrast and forced colors.

```ts
import { Button, GlassEffectContainer, Image, glassEffect, mountView } from "swiftui-web-engines";

const photo = Image({ src: "/cover.jpg", alt: "", style: "width:100%" });
const style = "min-height:44px;padding-inline:18px";
const controls = GlassEffectContainer({
  spacing: 16, style: "position:fixed;left:16px;bottom:16px;gap:8px"
}, glassEffect(Button({ style, action: play }, "Play")),
   glassEffect(Button({ style, action: next }, "Next")));
const screen = mountView(document.body, photo, controls);
// Call screen.dispose() when leaving this screen.
```

The CSS gap puts the two buttons 8 pixels apart. The container’s `spacing` sets the distance at which neighboring controls with matching material, tint and artwork settings share a lens and rim. They separate as they move apart. Each keeps its own focus and hit area. The joins are an approximation, especially for uneven corners.

Use `glassEffect(control, "clear")` for a clearer lens or `glassEffect(panel, "regular", 24)` for a rounded rectangle. Interactive controls respond to hover and press. The renderer adapts foreground color to the backdrop when it can sample it. Set `--glass-ink` for a fixed label color. Plain DOM apps can call `attachGlassSurface(element)` and dispose the returned binding. [React, Next.js, Vue and Svelte](docs/adapters.md#liquid-glass) use the same renderer.

For clear glass over moving media, use `glassEffect(control, { material: "clear", artwork: "#poster, #preview" })`. Keep both elements mounted and animate the video’s opacity over the poster so the refraction and tint stay consistent throughout the fade. Set `--glass-ink: white` on the control or an ancestor for fixed white labels and reflections that follow the colors beneath the rim.

Glass defaults to a continuous G² capsule. Its clip, rim and refraction follow all four CSS corner radii during resizing and transitions. Each corner uses one radius, taking the first value of an elliptical pair. An explicit glass radius overrides CSS. A full-radius square stays circular. Use `glassEffect(control, { cornerStyle: "continuous" })` to smooth a square too, or `cornerStyle: "circular"` for semicircular ends. Set `--glass-tint` for the material color and leave the host background transparent.

The automatic renderer samples readable images, single-image CSS backgrounds including sprites, live canvas and video, and common element-sized linear, radial and conic gradients. Eligible clear lenses over one photo use WebGL 2 when available. Canvas combines multiple sources and handles joined shapes. Use same-origin media or enable CORS.

Text, arbitrary HTML, unreadable media and unsupported backgrounds such as custom gradient tiles rely on the browser’s backdrop filter. That can mean blur alone in browsers without SVG backdrop displacement. Surfaces above 512,000 CSS pixels also use browser compositing.

## Faxflix

Open [Faxflix](https://swiftui-web.pages.dev/faxflix/) to search by title or cast, browse episodes by season and scrub through a preview made from stills. The [demo](examples/faxflix/) runs entirely in the browser. Playback is simulated and progress resets on reload.

The horizontal shelves and search use widescreen posters with English titles. The carousel layers title logos over separate backdrops. Each show includes four episodes from each of its first two seasons, with durations in whole minutes from TMDB. See the [image credits](https://swiftui-web.pages.dev/faxflix/credits.html) and [TMDB usage terms](https://developer.themoviedb.org/docs/faq).

To run it locally, [build the demo site](#build-the-demo-site) and open [localhost:8080/faxflix/](http://127.0.0.1:8080/faxflix/).

## Coda

Run `npm ci` once, then `npm run music` and open [Coda](http://127.0.0.1:4176/). This [music player](examples/music/) uses the framework-independent package directly. Playback starts with your first Play action.

| Action | Touch or pointer | Keyboard |
| --- | --- | --- |
| Open Now Playing | Tap the name or drag the thumbnail up | Focus the track name and press Enter |
| Minimize | Drag the artwork down, reverse partway to cancel, or use the chevron | Escape |
| Change tracks | Swipe on the cover, scroll horizontally, Shift + wheel, or use the skip buttons | Left or Right |
| Seek | Scrub the timeline or tap a line in Low Tide | Shift + Left or Right jumps ten seconds. Focus a range to adjust it directly. |
| Search | Use the search field on desktop or the separate Search button on mobile | / |
| Edit Up Next | Select Up Next or the queue icon, then use the row arrows to reorder | Tab to a row arrow and press Enter. Escape closes Up Next. |

The [view tree](examples/music/shell.js) uses `NavigationSplitView` and `Inspector` to give Up Next its own column on wide screens and a full page on compact screens. In Now Playing, the artwork and controls move together while the queue fades in. The [player](examples/music/player.js) carries drag velocity into the release spring and keeps lyrics synchronized to the audio clock. Play and Favorite use clear glass. The compact `TabBar` and its player accessory get glass automatically.

On a phone, scroll down to bring the mini player inline with the selected tab and Search. Scroll back or tap the selected tab to expand the bar. The [interaction guide](docs/interaction.md#keep-an-inspector-open-across-presentations) shows how to use both transitions in your own app.

Eight local tracks and generated artwork are included. Radio plays mixes of the bundled tracks. Low Tide has timed spoken lines. To try your own, select **Import music** or the plus button and choose audio files, optionally with matching `.lrc` files in the same selection. Imported audio and lyrics stay in the current tab until reload. Only favorites and play history for bundled songs are stored locally. Media controls and programmatic volume depend on browser support.

- `npm run build:music` copies the site into `build/music/`. Serve it over HTTP with support for byte ranges for reliable seeking.
- `npm run test:music` exercises the player. Use `BROWSER=webkit npm run test:music` for Playwright WebKit. `npm run test:adapters` checks actual mounted components.
- `npm run record:music` records isolated Chrome mouse and touch sessions with FFmpeg. It takes sound only from the tab's audio element and checks synchronization against the playing tracks.
- `npm run measure:interaction` compares a browser cover transition against SwiftUI spring samples on a Mac. Set `BROWSER=webkit` to switch engines. The position comparison uses the same times as browser animation callbacks. `npm run test:native` also checks 39 samples of position, velocity and acceleration across releases and reversals. These compare mathematical trajectories and browser geometry. Physical touch latency and ProMotion pacing still require device testing.

## Vista

Run `npm ci` once, then `npm run vista` and open [Vista](http://127.0.0.1:4175/). The [gallery](examples/vista/app.js) uses the same [32 credited photographs](examples/parks/PHOTOS.md) as Parks. The image fills the browser across phone, tablet and desktop layouts. Search by location, browse the library, or save favorites in this browser. Each selected photo has its own URL fragment.

| To | Touch or pen | Mouse or trackpad | Keyboard |
| --- | --- | --- | --- |
| Change photos | Swipe or tap an arrow | Drag, click an arrow, scroll horizontally or use Shift + wheel | Left, Right, Home, End |
| Explore the strip | Pan, then tap | Drag the strip, use the wheel over it, or click a thumbnail | Tab into the strip, then use arrows |
| View a photo alone | Tap the image | Click the image or expand icon | F, then Escape to return |
| Search or read details | Tap search or info | Click search or info | / or I |
| Dismiss a sheet | Pull down on its handle or tap Close | Drag its handle, click the backdrop or Close | Escape |

Open [Hurricane Ridge](https://swiftui-web.pages.dev/vista/#olympic-1) to see the controls against an overcast sky.

`npm run record:vista` replays real-time Chrome input and records only the test tab. It requires FFmpeg. The files retain the original photo credits in the comment field. `npm run measure:vista` compares animation frame intervals across the same four transitions with optical sampling on and off. Set `BROWSER=webkit` to run the same check in WebKit. These are browser callback intervals on the host Mac. A 60 fps recording timeline is independent of the number of frames produced by the compositor.

Run `npm run build:vista` to assemble the portable static site in `build/vista/`. Serve this directory over HTTP or HTTPS. The image URLs and imports are relative, so it also works under a subdirectory. The development server listens only on the loopback interface.

The following baseline runs used the earlier automatic ink setting and a warmed image cache. Times are median / 95th percentile in milliseconds. Both viewport sizes ran on the same Mac. The control condition retained the animation and removed the lens canvas from layout. Vista requested WebGL 2 on both browsers.

| Browser and viewport | With refraction | Without refraction |
| --- | --- | --- |
| Chrome 159 · 1440 × 900 at 1× | 16.7 / 16.8 | 16.7 / 16.7 |
| Chrome 159 · 390 × 844 at 3× | 16.7 / 16.7 | 16.7 / 16.7 |
| WebKit 27.2 · 1440 × 900 at 1× | 33 / 35 | 33 / 35 |
| WebKit 27.2 · 390 × 844 at 3× | 33 / 34 | 33 / 34 |

Both browser suites exercise clicks, mouse drags, horizontal wheel bursts, Shift + wheel, keyboard controls and taps. Chrome also runs two hybrid-input tests using its touch injection protocol. These switch between touch and mouse on the same page, exercise cancelled swipes and pull down the info sheet.

### Glass over a moving image

`attachGlassEffect` draws into a dedicated canvas behind the controls. The host provides a readable fallback and clips the material. The visible image and the lens use the same source geometry.

```html
<img id="scene" src="/photos/yosemite-0.jpg" alt="Evening light in Yosemite Valley">
<button class="glass"><canvas aria-hidden="true"></canvas>Library</button>
```

```css
#scene { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.glass { position: relative; isolation: isolate; border-radius: 999px; background: #262626; color: white; min-height: 48px; padding-inline: 20px; }
.glass[data-ink="black"] { background: #efefef; color: #080808; }
.glass canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: -1; pointer-events: none; }
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .glass, .glass[data-ink] { background: white; color: black; }
}
```

```ts
import { attachContinuousShape, attachGlassEffect } from "swiftui-web-engines";

const button = document.querySelector<HTMLButtonElement>(".glass")!;
const canvas = button.querySelector("canvas")!;
const contour = attachContinuousShape(canvas, { cornerRadius: 999 });
const glass = attachGlassEffect(canvas, {
  sources: [document.querySelector<HTMLImageElement>("#scene")!],
  renderer: "webgl2",
  colorScheme: "dark",
  onInkChange(ink) {
    if (ink) button.dataset.ink = ink;
    else delete button.dataset.ink;
  },
});
```

Source loads, resizes, scrolling and accessibility preferences refresh automatically. Call `glass.render()` from the animation frame that moves a source or the lens with a transform. Call `glass.dispose()` and `contour.dispose()` on unmount. The sample only schedules frames while dragging or settling. Fixed controls share decoded textures. The renderer caches displacement fields and samples just the control footprints.

- Vista opts into `renderer: "webgl2"`. A shared WebGL 2 context handles refraction, two-pass scattering, color and reflections. Each control retains a 2D canvas. Fixed color schemes skip foreground sampling. Automatic ink selection uses a sparse CPU sample of the source without waiting for GPU readback. The library default is `"canvas"`. Read `glass.renderer` after rendering to check which path drew the frame.
- The shader path supports the SwiftUI profile with clear glass, up to two opaque sources covering the lens and blur kernels up to 18 pixels in radius. Hardware filtering combines each adjacent pair of samples in a single texture fetch. It handles adjacent photos during horizontal paging. The CPU path takes over for unsupported inputs, gaps, unavailable hardware and context loss. Both paths default to the device pixel ratio capped at 2×, with additional backing-store limits for large panels.
- Use opaque, unbordered, axis-aligned images in paint order. The renderer handles object-fit, percentage and pixel positions, translation and positive scale. Use same-origin assets or enable CORS on both the image and server. Missing, unreadable or offscreen sources fall back to the host. CSS filters, arbitrary DOM, overlapping transparent layers and video are outside the image sampler.
- Set `radius` in CSS pixels to match the control. The default is a capsule. The default `finish: "clear"` scatters the image, applies a measured color response and adds a one-point highlight. Use `light` or `dark` for the previous stylized CSS filters, or `none` for raw sampling. Give the canvas explicit CSS dimensions independent of its backing store.
- The default `clarity: 1` paints the complete lens. At lower values the background shows through evenly inside the thin reflecting edge. Refraction strength no longer controls opacity. Avoid applying another tint, opacity or gradient to the canvas.
- For moving content, set `colorScheme: "dark"` for white labels or `"light"` for black labels. Vista uses the dark appearance. The material follows each pixel through a swipe, so a passing bright area cannot flip the rest of the control. The optional `onInkChange` receives `black` or `white` for the foreground and `null` on fallback or disposal.
- With `onInkChange` alone the label color is automatic. This still uses different switching thresholds in each direction, so near the threshold it can depend on the previous frame. Omit both settings for the bare SwiftUI clear material.
- When an image sits beneath a black scrim, set `backdropBrightness` to the fraction of light it transmits. A 25% black overlay transmits `0.75`. Vista uses a callback taking the lens bounds to sample its page gradient at the center of each control. This approximation works well for small controls over gradual changes. [Try the Zion scene](https://swiftui-web.pages.dev/vista/#zion-1).
- `glassField(width, height, radius, scale)` is the DOM-free part. It returns signed pixel offsets and highlights. The default fits measured SwiftUI clear-glass displacement. For an independent Snell model, use `profile: "physical"` or supply `bevel`, `depth` or `refractiveIndex`. The physical profile assumes a smooth convex shoulder with the image on the rear plane.
- Run `npm run compare:glass` to generate the Lake McDonald and stripe references using SwiftUI and Chrome. `npm run test:glass` remeasures centerline displacement on a Mac with the Liquid Glass SDK and runtime, with transparency enabled. It also checks material response in both appearances. The [displacement](test/fixtures/glass.json) and [material](test/fixtures/glass-material.json) fixtures run in `npm test` on other platforms.

#### Testing the control material

Run `npm run test:controls` and `BROWSER=webkit npm run test:controls`. For a visual review, run `npm run compare:controls` to regenerate the 32-photo contact sheet.

- Compare the dark control curve with [60 reference regions](test/fixtures/control-center.json) from three Control Center screenshots. The backdrop values are mean sRGB samples from the matching shaded photo at 1512 × 837 and 2×. They include the page gradient. The fit also accounts for the dimming introduced by Control Center itself. The fixture stores numerical samples only.
- Check the final dark material on all 256 neutral levels and a grid of 35,937 sRGB colors. To keep small white text legible, Vista compresses bright regions before adding reflections. On bright snow and clouds it can therefore appear darker than Control Center. The test reports errors before and after this adjustment separately.
- Measure the actual cloudy capsule, two circular buttons, the first eight points of their rims and the blue sky. Check for interior bands, inspect other shapes and compare GPU and CPU output during motion. Controls soften texture at an estimated 3 pt standard deviation, while the bare SwiftUI reference keeps 1.18 pt. Tests compare fine and broad patterns at five raster scales.
- Page through all 32 photos forwards and backwards at desktop, tablet and phone sizes. Compare each of six controls in both directions. The slow drag test follows the same image pixels beneath the center of the toolbar to detect a flash when a new photo enters.
- `npm run measure:contrast` compares rendered backgrounds at opaque glyph positions over all 32 photos at four viewport sizes. The command fails below 4.5:1 for unselected navigation text or 3:1 for header icons. This measures still frames in the test browser.

#### Renderer timing

`npm run measure:renderers` compares the backends over 90 warmed frames with one moving 368 × 54 CSS pixel capsule at 2× in the dark appearance. Set `BROWSER=webkit` for WebKit. Each run starts with the image decoded. Initial attachment includes the first render. The table shows measurements in milliseconds on the same Mac with an Apple M4 Max.

| Browser | Backend | Initial attach | Mean time in `render()` | 95th percentile frame interval |
| --- | --- | ---: | ---: | ---: |
| Chrome 159 | Canvas | 27.9 | 4.59 | 16.7 |
| Chrome 159 | WebGL 2 | 29.0 | 0.32 | 16.7 |
| WebKit 27.2 | Canvas | 25 | 6.10 | 34 |
| WebKit 27.2 | WebGL 2 | 21 | 0.61 | 34 |

The time inside `render()` includes main-thread work and driver stalls. GPU execution can continue after the call returns. The measured benefit was more time available on the main thread within each frame. These headless measurements do not establish frame rates on physical phones.

## Parks

Run `npm ci`, then `npm run parks`. Open [Parks](http://127.0.0.1:4174/). The [web example](examples/parks/app.js) and [native SwiftUI reference](examples/native/README.md) share eight parks, 24 places, [photographs](examples/parks/PHOTOS.md) and [sources](examples/parks/SOURCES.md). Both store favorites and preferences locally and independently.

1. Tap the Yosemite photo. The image expands from its current bounds into the new page.
2. Save the park and open Tunnel View. Drag from the leading 24 px. Reverse before letting go to cancel, or flick across to return. A back button, Escape and browser history also work.
3. Go back to Explore and try a list row. Rows use a horizontal push with parallax. The featured card uses a matched zoom when the top image is visible.
4. Sort by state, switch tabs or search for a landmark. Change appearance and row size in Settings. Drag the handle down to dismiss the sheet.

Use `swift run --package-path examples/native Parks` on a Mac with the Swift toolchain to open the native reference. `examples/native/test.sh` verifies its data and behavior. The web UI uses plain ES modules. The native reference uses SwiftUI views and system controls.

## Build the demo site

Run `npm ci` and `npm run build:demos`. Serve `build/pages/` over HTTP to try the gallery and five independent apps. Cloudflare Pages uses that same directory as its static output. For example, `python3 -m http.server 8080 --bind 127.0.0.1 --directory build/pages` serves the gallery at [localhost](http://127.0.0.1:8080/).

Run `npm run test:demos` to check [Faxflix](#faxflix) with delayed stylesheets, verify that the footer stays reachable and catch unexpected network requests. Set `BROWSER=webkit` or `BROWSER=firefox` to change engines.

### Controls used by the demos

- Spring Lab uses `Picker({ name, value, "aria-label": "Spring preset" }, options)` for a segmented control. Each option has a `label`, a string `value` and an optional `disabled` flag. The segments use native radio inputs, so give each group a unique name within its form.
- Vista uses `attachScrollDrag(row, { verticalWheel: true })` to scroll a horizontal strip with a mouse wheel. At the ends, the page can scroll normally. Touch scrolling stays native. Call the returned function to detach the gesture.

## Run locally

Use a recent Node.js release and npm. The local reference run used Node 26.

```sh
npm ci
npm test
npm run bench
npm run lab
```

- `npm test` builds the package and checks the engines against saved SwiftUI reference data.
- `npm run test:native` captures fresh data from SwiftUI on macOS using `xcrun` and the Swift command line tools.
- `npm run test:browser` runs isolated Chrome or Chromium tests. On macOS it prefers an installed Google Chrome.
- `npm run test:firefox` runs the framework, motion and glass regression tests in Playwright Firefox. Install it with `npx playwright install firefox`.
- `npm run test:webkit` runs the same scenarios in Playwright WebKit. Use `npx playwright install chromium webkit` to provision missing test browsers.
- `npm run bench` reports median and p95 batch means for math, input and path generation. It excludes browser scheduling, painting and compositing.
- `npm run measure:navigation` samples a real SwiftUI navigation stack in a nonactivating, offscreen macOS window. This observes only the test application.
- `npm run measure:browser` measures actual page positions at animation frames in the local web app. Set `BROWSER=webkit` to run WebKit.
- `npm run record:parks` records a fresh touch walkthrough from an isolated Chrome tab. It requires FFmpeg with H.264 support and replaces `artifacts/parks.mp4`. The 60 fps file holds unchanged frames according to Chrome’s frame timestamps.
- `npm run lab` serves [Spring Lab](http://127.0.0.1:4173/) on this computer. Select **Classic** or **Liquid Glass** under the title. Your browser remembers the appearance independently of the motion controls. Change the preset, adjust a corner, then drag the tile or reverse it while it moves. The chart shows a reference crossing from rest. Real releases inherit your flick velocity.

The package name is a working name. It is private and has no published release. After `npm run build`, use its package exports in this workspace or import `./dist/index.js` directly. The root entry point is safe to import during server rendering. The `/core` entry point also compiles without TypeScript's DOM library.

## Try a swipe interaction

This example moves a surface horizontally, with a dedicated drag handle inside it. It can be interrupted while settling. Wire native buttons to `open` and `close` to give keyboard and assistive technology users the same actions. Give the handle `touch-action: pan-y pinch-zoom` and `user-select: none` in CSS. Put shadows and focus rings outside the clipped layer.

```ts
import { attachMotion, attachRoundedClip, attachSnapDrag, Spring } from "swiftui-web-engines";

export function mount(surface: HTMLElement, handle: HTMLElement, background: HTMLElement) {
  const clip = attachRoundedClip(background, { cornerRadius: 24 });
  const motion = attachMotion(surface, {
    property: "translateX",
    initialValue: 0,
    spring: Spring.snappy({ duration: 0.38 }),
  });
  const detach = attachSnapDrag(handle, {
    motion,
    snapPoints: [0, 240],
    limit: 72,
  });
  return {
    open: () => motion.animate(240),
    close: () => motion.animate(0),
    dispose() {
      detach();
      motion.dispose();
      clip.dispose();
    },
  };
}
```

Call `mount` after the DOM nodes exist. Return its cleanup from a React or Next.js client effect, a Svelte action or a Vue unmount hook. Use the framework for application state. A spring settles without per-frame framework renders.

## Navigation and interactions

```ts
import { attachNavigationStack, attachButtonStyle } from "swiftui-web-engines";

const stack = attachNavigationStack(host, rootPage);
const release = attachButtonStyle(openButton);
openButton.onclick = () => {
  const page = makeParkPage();
  const back = page.querySelector("button")!;
  back.onclick = () => void stack.pop();
  void stack.push(page, { source: photoCard, sourceRadius: 24, focus: back });
};
// On unmount, call release() and stack.dispose().
```

Use a positioned host with `overflow: hidden`. Each page needs an opaque background, `position: absolute; inset: 0; isolation: isolate` and its own scrolling area. The root starts inside the host. Pass detached elements for destinations. The stack keeps covered pages mounted and inert, restores the opener’s focus when possible and removes popped pages. The application owns history and routes.

- `attachNavigationStack` defaults to horizontal pushes. Pass a visible `source` for a zoom to a matching, top-aligned image. Omit `sourceRadius` to follow the source’s four corner radii. Use `data-navigation-scroll` on a nested destination scroller to fall back to a slide if the photo has scrolled away. The spring drives page translation, dimming and the return gesture. The leading edge follows the layout direction at attachment.
- `attachSheet` uses a native modal dialog. Supply a panel, backdrop and dedicated drag handle with `touch-action: none`. The panel can be grabbed during a transition. The dialog supplies keyboard focus containment and dismissal.
- `attachTabView` takes native buttons and overlapping panels in matching DOM order. It preserves the panels' scroll and input state. A button-width indicator can follow the selection.
- `attachButtonStyle` adds spring pressure feedback to an existing control. Activation stays with the browser. `animateLayout(elements, update)` animates the changed positions of retained list items after a synchronous update. Keep stable elements and avoid rotated or scaled ancestors.

## Engine contracts

**Motion.** `Spring.smooth()`, `Spring.snappy()` and `Spring.bouncy()` accept `duration` and `extraBounce`. For custom curves, construct `new Spring({ duration, bounce })` or `new Spring({ mass, stiffness, damping })`. `sample({ from, to, initialVelocity, time })` returns position as `value`, velocity and acceleration. Times are seconds and velocities are signed units per second. Perceptual duration sets the natural period. The settling time depends on the error tolerance and release velocity.

`springKeyframes` samples adaptively using an acceleration bound. Its absolute tolerance defaults to 0.001. `attachMotion` uses property-specific defaults, including 0.05 CSS px for translation, and passes the curve to Web Animations. The error bound applies to mathematical interpolation. Browser rounding can add error. Nonsettling curves and curves requiring more than 16,384 keyframes are rejected.

- `set(value, velocity)` drives direct manipulation. `animate(target)` inherits velocity from the running animation's timeline and resolves to `finished`, `interrupted` or `disposed`.
- `stop()` freezes the current position. External cancellation of the underlying browser effect reveals its destination. `dispose()` restores the previous inline declaration.
- Supported channels are `translateX`, `translateXPercent`, `translateY`, `rotate` in degrees, `scale`, `opacity` and `height` in CSS pixels. Height changes require layout. Both translation axes own the same CSS property. Use separate layers for independent axes. Avoid competing transitions on owned properties.
- Reduced motion follows the system preference, including mid-animation changes, unless explicitly overridden. Without Web Animations, targets apply immediately.

**Gestures.** `DragGesture` takes timestamped positions. `attachDragGesture` adds pointer capture and coalesced events. The default recognition threshold is 10 CSS px. Speed is a recent weighted fit. Identical release coordinates within 20 ms preserve flick speed. End projection defaults to 0.2 seconds. These are adjustable web interaction models where documented, with no assertion of exact native touch prediction.

`rubberBand` applies resistance to both position and speed. `nearestSnapPoint` uses velocity to break ties. `attachSnapDrag` composes these with a motion binding. A dedicated handle grabs immediately. Set a positive `minimumDistance` for directional recognition on a shared surface. The binding copies snap points at attachment. Reattach when they change. For actions use native buttons, since the drag listener does not suppress browser clicks.

Coda and Vista use [`attachPagerMotion`](docs/interaction.md#page-through-artwork) for drag, wheel and keyboard paging. It carries release velocity into the spring and lets you grab a moving page again.

For direct access to the gesture, `attachPaging(element, { onDrag, onRelease })` combines primary pointer drags and horizontal wheel strokes. Configure `touch-action: pan-y pinch-zoom` and `user-select: none` on the viewport. Leftward movement yields positive progress. Release reports a direction of −1, 0 or 1 and a velocity in viewport widths per second. Momentum events separated by less than 160 ms belong to one stroke. Buttons, inputs and descendants marked `data-paging-ignore` keep their own interactions. Provide visible buttons and keyboard actions for the same destinations.

**Shapes.** `RoundedRectangle` and `UnevenRoundedRectangle` return `svgPath`, CSS `clipPath` and the fitted radii. The default continuous curve matches tangent and curvature at its joins. Choose `curve: "swiftUI"` for sampled SwiftUI control points or `style: "circular"` for ordinary circular corners. Uneven radii use logical leading and trailing names and support right-to-left layout. `attachRoundedClip` uses a local border box and updates fractional dimensions through ResizeObserver before paint.

**Appearance.** `resolveEnvironment` merges subtree preferences. `semanticTokens` and `environmentVariables` produce values without reading the DOM. `observeEnvironment` tracks system color scheme, contrast, reduced transparency and reduced motion. The `classic` and `liquidGlass` themes provide interchangeable CSS colors, spacing and material settings. These CSS settings provide a fallback. The image-backed glass binding adds calibrated refraction to selected controls.

## Fidelity checks

The Swift programs in `tools/` generate the references in `test/fixtures/`. The initial capture used macOS 27.2.1 with the 27.2 SDK. Re-run the live comparison when changing trajectories or corner fitting.

| Measurement | Observed result |
| --- | --- |
| 264 SwiftUI spring samples | Maximum position error below 6 × 10⁻¹⁴ units and velocity error below 2 × 10⁻¹² units/s after the overdamping correction below |
| 91 native cubic segments in SwiftUI mode | Maximum coordinate error below 0.000003 pt |
| 5,544 bidirectional outline comparisons in G² mode | Maximum sampled deviation below 0.048 pt |
| 320 apparent displacement samples at 2× | Maximum absolute error 0.2111 pt across five clear capsule heights |

[GlassReference.swift](tools/GlassReference.swift) renders a sinusoid at 24 phases, with and without the material. Phase differences estimate where each rim samples the underlying image. The model fits 44, 48, 54 and 64 pt capsules. On a separate 50 pt capsule the root mean square error was 0.062 pt and the maximum was 0.144 pt. These numbers describe the mathematical displacement field on the horizontal centerline. Other shapes and sizes are approximations.

[GlassMaterialReference.swift](tools/GlassMaterialReference.swift) samples 14 uniform colors behind a 54 pt capsule in light and dark appearances. Both returned the same color response in this macOS SwiftUI renderer. The fitted clear finish had a maximum center error of one channel level and a maximum rim luma error of two levels on a 0–255 scale. The reference comes from an unlabeled SwiftUI clear capsule. Vista uses a separate dark control response with contrast protection for labels. Control Center and physical iOS devices may use different compositing.

On this macOS runtime, SwiftUI's overdamped velocity getter includes a displacement offset after time zero. Its stiffness getter also differs from the coefficient implied by the motion. The web engine uses the position derivative and physical stiffness. The comparison checks the correction against 63 finite-difference native slopes. See `test/spring-reference.test.mjs`.

The separate page experiment uses `navigationSpring` with duration 0.49 and bounce −0.02. These are medians of three foreground page pushes on the development Mac. The SwiftUI clock starts at the path change. The web clock starts at the click event in the Acadia row. Both measurements include scheduling time and exclude touch input latency.

| Runtime | Halfway | 90% | 99% |
| --- | ---: | ---: | ---: |
| SwiftUI on macOS 27.2.1, 390 pt | 148 ms | 328 ms | 558 ms |
| Headless Chrome 159, 390 CSS px | 147 ms | 327 ms | 557 ms |
| Playwright WebKit 27.2, 390 CSS px | 158 ms | 339 ms | 569 ms |

The scripts also report raw error and residual error after fitting a constant scheduling offset. The table uses unadjusted elapsed times. Zoom, parallax, dimming and swipe thresholds are web design choices.

Physical iPhone checks are still needed for touch latency, missed frames and scrolling at 60 and 120 Hz. The recording and headless measurements document the behavior on this Mac.
