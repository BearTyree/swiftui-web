// xcrun --sdk macosx swift tools/GlassMaterialReference.swift
// Only the SwiftUI views generated here are sampled. No screen capture.
import AppKit
import SwiftUI

let scale = 2.0
let width = 320.0
let height = 54.0
let margin = 32.0
let swatches = [0, 32, 64, 96, 128, 160, 192, 224, 255].map { [$0, $0, $0] } +
    [[181, 176, 167], [68, 116, 159], [55, 100, 60], [193, 122, 38], [148, 45, 60]]
// Pixel centers in points from the top or bottom edge. Negative values sample the shadow.
let rows = [-32, -24, -16, -12, -8, -6, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7,
            8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 44, 48, 53]

struct Probe: View {
    let scheme: ColorScheme
    let rgb: [Int]

    var body: some View {
        ZStack {
            Color(.sRGB, red: Double(rgb[0])/255, green: Double(rgb[1])/255, blue: Double(rgb[2])/255)
            Color.clear.frame(width: width, height: height).glassEffect(.clear, in: .capsule)
        }
        .frame(width: width + 2 * margin, height: height + 2 * margin)
        .environment(\.colorScheme, scheme)
    }
}

struct Trace: Encodable {
    let scheme: String
    let source, center, bare: [Int]
    // Rec.709 luma in sRGB code values from 0 to 255, indexed by distance.
    let top, bottom: [Double]
}
struct Capture: Encodable {
    let runtime = ProcessInfo.processInfo.operatingSystemVersionString
    let width, height, scale: Double
    let distance: [Double]
    let traces: [Trace]
}

@MainActor func measure(_ scheme: ColorScheme, _ source: [Int]) -> Trace {
    let renderer = ImageRenderer(content: Probe(scheme: scheme, rgb: source))
    renderer.scale = scale
    guard let image = renderer.cgImage else { fatalError("ImageRenderer failed") }
    // Convert to explicit 8-bit sRGB. NSBitmapImageRep.colorAt can treat
    // sRGB bytes as calibrated RGB, applying a second transfer function.
    precondition(image.width == Int((width + 2 * margin) * scale))
    let context = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8,
                            bytesPerRow: 4 * image.width, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    defer { withExtendedLifetime(context) {} }
    let pixels = context.data!.assumingMemoryBound(to: UInt8.self)
    let mid = image.width / 2
    func bytes(_ x: Int, _ y: Int) -> [Int] {
        let offset = 4 * (image.width * y + x)
        return (0..<3).map { Int(pixels[offset + $0]) }
    }
    func luma(_ y: Int) -> Double {
        var sum = 0.0
        for x in (mid - 8)..<(mid + 8) {
            let c = bytes(x, y)
            sum += 0.2126 * Double(c[0]) + 0.7152 * Double(c[1]) + 0.0722 * Double(c[2])
        }
        return (sum * (10.0 / 16)).rounded() / 10
    }
    let back = bytes(0, 0)
    precondition(zip(back, source).allSatisfy { abs($0 - $1) < 2 }, "Unexpected background")
    let center = bytes(mid, image.height / 2)
    let offset = Int(margin * scale)
    let top = rows.map { luma(offset + $0) }
    let bottom = rows.map { luma(image.height - 1 - offset - $0) }
    return Trace(scheme: scheme == .light ? "light" : "dark", source: source,
                 center: center, bare: back, top: top, bottom: bottom)
}

// Initialize the material in an offscreen hosting view before using ImageRenderer.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let left = NSScreen.screens.map { $0.frame.minX }.min() ?? 0
let frame = NSRect(x: left - 2000, y: -2000, width: width + 2 * margin, height: height + 2 * margin)
let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                    backing: .buffered, defer: false)
panel.isReleasedWhenClosed = false
panel.ignoresMouseEvents = true
panel.hidesOnDeactivate = false
panel.contentView = NSHostingView(rootView: Probe(scheme: .light, rgb: swatches[4]))
panel.setFrame(frame, display: true)
precondition(!NSScreen.screens.contains { $0.frame.intersects(panel.frame) })
panel.orderFront(nil)

let timer = Timer(timeInterval: 0.4, repeats: false) { _ in
    MainActor.assumeIsolated {
        var traces: [Trace] = []
        for scheme in [ColorScheme.light, .dark] {
            let samples = swatches.map { measure(scheme, $0) }
            precondition(samples.contains { trace in
                trace.top.contains { abs($0 - trace.top[0]) > 10 }
            }, "Native glass not detected")
            traces.append(contentsOf: samples)
        }
        panel.orderOut(nil)
        panel.close()
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let distance = rows.map { (Double($0) + 0.5) / scale }
        let capture = Capture(width: width, height: height, scale: scale, distance: distance, traces: traces)
        FileHandle.standardOutput.write(try! encoder.encode(capture))
        exit(0)
    }
}
RunLoop.main.add(timer, forMode: .common)
app.run()
