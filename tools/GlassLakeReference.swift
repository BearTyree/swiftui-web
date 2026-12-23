// xcrun --sdk macosx swift tools/GlassLakeReference.swift > /tmp/native-vista-lake.png
// Render only the scene below. Photo attribution is in examples/parks/PHOTOS.md.
import AppKit
import SwiftUI

let source = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .appendingPathComponent("../examples/parks/photos/glacier-1.jpg")
let lake = NSImage(contentsOf: source)!
let scene = CGSize(width: 1280, height: 800)
let crop = CGRect(x: 416, y: 4, width: 448, height: 110)
let scale = 2.0

struct Reference: View {
    let showGlass: Bool

    var body: some View {
        Image(nsImage: lake).resizable().scaledToFill()
            .frame(width: scene.width, height: scene.height).clipped()
            .overlay(alignment: .top) {
                if showGlass {
                    Color.clear.frame(width: 368, height: 54)
                        .glassEffect(.clear, in: .capsule)
                        .padding(.top, 32)
                }
            }
            .environment(\.colorScheme, .dark)
    }
}

@MainActor func capture(showGlass: Bool) -> NSBitmapImageRep {
    let renderer = ImageRenderer(content: Reference(showGlass: showGlass))
    renderer.scale = scale
    guard let full = renderer.cgImage,
          let image = full.cropping(to: crop.applying(.init(scaleX: scale, y: scale)))
    else { fatalError("SwiftUI rendering failed") }
    return NSBitmapImageRep(cgImage: image)
}

// Initialize the material in this process without taking focus or showing a window.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let left = NSScreen.screens.map { $0.frame.minX }.min() ?? 0
let frame = NSRect(origin: CGPoint(x: left - 2000, y: -2000), size: scene)
let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                    backing: .buffered, defer: false)
panel.isReleasedWhenClosed = false
panel.ignoresMouseEvents = true
panel.hidesOnDeactivate = false
panel.contentView = NSHostingView(rootView: Reference(showGlass: true))
panel.setFrame(frame, display: true)
precondition(!NSScreen.screens.contains { $0.frame.intersects(panel.frame) })
panel.orderFront(nil)

let timer = Timer(timeInterval: 0.4, repeats: false) { _ in
    MainActor.assumeIsolated {
        let bare = capture(showGlass: false)
        let covered = capture(showGlass: true)
        panel.orderOut(nil)
        panel.close()
        // ImageRenderer can silently omit the effect. Check for a change within the control.
        let center = covered.pixelsHigh / 2
        let visible = stride(from: 100, to: covered.pixelsWide - 100, by: 8).contains { x in
            let a = bare.colorAt(x: x, y: center)!.usingColorSpace(.sRGB)!
            let b = covered.colorAt(x: x, y: center)!.usingColorSpace(.sRGB)!
            return abs(a.redComponent - b.redComponent) > 0.02
        }
        precondition(visible, "Native glass was not rendered")
        guard let png = covered.representation(using: .png, properties: [:])
        else { fatalError("PNG encoding failed") }
        FileHandle.standardOutput.write(png)
        exit(0)
    }
}
RunLoop.main.add(timer, forMode: .common)
app.run()
