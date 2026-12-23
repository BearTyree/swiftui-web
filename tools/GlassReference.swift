// xcrun --sdk macosx swift tools/GlassReference.swift
// Probe only the SwiftUI view below. This never captures the screen.
import AppKit
import SwiftUI

let scale = 2.0
let width = 320.0
let rampInset = 80.0
let period = 96.0
let phases = 24
let count = 64

// A sinusoid encodes horizontal position. Sample its first harmonic over
// equally spaced phases to reject static highlights and contrast changes.
struct Probe: View {
    let height: Double
    let phase: Double
    let glass: Bool
    var stripes = false

    var body: some View {
        ZStack {
            Canvas { context, size in
                for x in 0..<Int((width + 2 * rampInset) * scale) {
                    let u = (Double(x) + 0.5) / scale
                    let c = stripes ? (Int(u / 7).isMultiple(of: 2) ? 0.13 : 0.94)
                        : 0.5 + 0.35 * cos(phase + u * 2 * .pi / period)
                    let rect = CGRect(x: Double(x) / scale, y: 0, width: 1 / scale, height: size.height)
                    context.fill(Path(rect), with: .color(Color(.sRGB, red: c, green: c, blue: c)))
                }
            }
            if glass {
                Color.clear.frame(width: width, height: height)
                    .glassEffect(.clear, in: .capsule)
            }
        }
        .frame(width: width + 2 * rampInset, height: height + 36)
        .environment(\.colorScheme, .light)
    }
}

struct Trace: Encodable {
    let height: Double
    let samples: [[Double]] // [distance inside rim in pt, signed inward displacement in pt]
}

struct Capture: Encodable {
    let runtime = ProcessInfo.processInfo.operatingSystemVersionString
    let width: Double
    let scale: Double
    let traces: [Trace]
}

@MainActor func readPhases(_ height: Double, glass: Bool) -> [Double] {
    var real = [Double](repeating: 0, count: 2 * count)
    var imag = real
    for frame in 0..<phases {
        let phase = Double(frame) * 2 * .pi / Double(phases)
        let render = ImageRenderer(content: Probe(height: height, phase: phase, glass: glass))
        render.scale = scale
        guard let image = render.cgImage else { fatalError("ImageRenderer failed") }
        let bitmap = NSBitmapImageRep(cgImage: image)
        precondition(bitmap.pixelsWide == Int((width + 2 * rampInset) * scale))
        for i in real.indices {
            let offset = Int(rampInset * scale) + i % count
            let x = i < count ? offset : bitmap.pixelsWide - 1 - offset
            let color = bitmap.colorAt(x: x, y: bitmap.pixelsHigh / 2)!.usingColorSpace(.sRGB)!
            real[i] += cos(phase) * color.redComponent
            imag[i] -= sin(phase) * color.redComponent
        }
    }
    return real.indices.map { i in
        precondition(hypot(real[i], imag[i]) > 0.1, "Insufficient signal to measure glass")
        return atan2(imag[i], real[i])
    }
}

@MainActor func measure(_ height: Double) -> Trace {
    let bare = readPhases(height, glass: false)
    let covered = readPhases(height, glass: true)
    let shifts = bare.indices.map { i in
        let delta = covered[i] - bare[i]
        // Phase is unambiguous for displacements below half the 96 pt period.
        return atan2(sin(delta), cos(delta)) * period / (2 * .pi)
    }
    let samples = (0..<count).map { i in
        let inward = (shifts[i] - shifts[i + count]) / 2
        return [(Double(i) + 0.5) / scale, (inward * 1000).rounded() / 1000]
    }
    precondition(samples[2][1] > 2 && abs(samples.last![1]) < 1,
                 "Native glass not detected. Check rendering support and accessibility preferences.")
    return Trace(height: height, samples: samples)
}

// A hosted glass view initializes the material for ImageRenderer on this
// runtime. Without it, SwiftUI can silently render only the background.
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let left = NSScreen.screens.map { $0.frame.minX }.min() ?? 0
let frame = NSRect(x: left - 2000, y: -2000, width: width + 2 * rampInset, height: 84)
let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                    backing: .buffered, defer: false)
panel.isReleasedWhenClosed = false
panel.ignoresMouseEvents = true
panel.hidesOnDeactivate = false
panel.contentView = NSHostingView(rootView: Probe(height: 48, phase: 0, glass: true))
panel.setFrame(frame, display: true)
precondition(!NSScreen.screens.contains { $0.frame.intersects(panel.frame) })
panel.orderFront(nil)

let timer = Timer(timeInterval: 0.4, repeats: false) { _ in
    MainActor.assumeIsolated {
        if CommandLine.arguments.contains("--stripes") {
            let render = ImageRenderer(content: Probe(height: 50, phase: 0, glass: true, stripes: true))
            render.scale = scale
            guard let image = render.cgImage,
                  let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
            else { fatalError("Unable to render clear glass") }
            panel.orderOut(nil)
            panel.close()
            FileHandle.standardOutput.write(png)
            exit(0)
        }
        let traces = [44.0, 48.0, 50.0, 54.0, 64.0].map { measure($0) }
        panel.orderOut(nil)
        panel.close()
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let capture = Capture(width: width, scale: scale, traces: traces)
        FileHandle.standardOutput.write(try! encoder.encode(capture))
        exit(0)
    }
}
RunLoop.main.add(timer, forMode: .common)
app.run()
