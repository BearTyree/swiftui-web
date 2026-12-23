# Parks in SwiftUI

This is the native reference for the [web example](../parks). The examples read the same eight park entries and photographs. Each stores its own saved parks and preferences.

From the repository root, use a Mac with macOS 15 or later and a Swift 6 toolchain with the macOS 15 SDK or later.

```sh
swift build --package-path examples/native
examples/native/test.sh
swift run --package-path examples/native Parks
```

The package executable reads the sibling `examples/parks` folder in place. Keep the checkout available when launching it. The tests validate sorting, park and landmark search, photographs and [credits](../parks/PHOTOS.md) without opening a window. The script runs `swift test` with the local Swift Testing plug-in path when available, since some standalone command-line toolchains skip macro discovery during a fresh build.

Swipe the featured photos or use the page dots. Open a park and select a place to push a second detail view. Tap a bookmark and check Saved. Settings contains compact rows, photo credits and park sources. The native material follows the operating system. The web app also has its own Liquid Glass switch. Reduce Motion turns off the custom spring effects.

## Comparing platforms

SwiftUI supplies the tab bar, navigation, sheet and scroll physics. macOS uses its own window controls and standard navigation. On iOS 18 and later, opening a featured photo uses a matched zoom when motion is enabled. The `ViewState` type alias selects SwiftUI’s State property wrapper on command-line toolchains without the SwiftUI macro plugin.

The package launches on macOS. To run the same source on an iPhone, make an iOS 18 or later SwiftUI app target in Xcode and replace its generated Swift files with those in `Sources/Parks`. Include `parks.json`, `PHOTOS.md`, `SOURCES.md` and the `photos` folder from `examples/parks` in Copy Bundle Resources, preserving the `photos` subdirectory. The package contains no signing settings or iOS app bundle.
