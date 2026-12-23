// Run with xcrun --sdk macosx swift tools/NavigationReference.swift.
// Sample only this process's offscreen NavigationStack. No screen recording.
import AppKit
import QuartzCore
import SwiftUI

final class Route: ObservableObject {
    @Published var path = [Int]()
    weak var marker: NSView?
}

struct Marker: NSViewRepresentable {
    let route: Route

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        view.wantsLayer = true
        route.marker = view
        return view
    }
    func updateNSView(_ view: NSView, context: Context) {}
}

struct Reference: View {
    @ObservedObject var route: Route

    var body: some View {
        NavigationStack(path: $route.path) {
            Color.orange.navigationDestination(for: Int.self) { _ in
                Color.cyan.overlay(Marker(route: route))
            }
        }
        .environment(\.layoutDirection, .leftToRight)
    }
}

struct Trace: Encodable {
    let direction: String
    var samples = [[Double]]() // Elapsed seconds since route change, destination's x in points.
}

struct Capture: Encodable {
    let runtime = ProcessInfo.processInfo.operatingSystemVersionString
    let reducedMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    let width: Double
    var traces = [Trace]()
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let left = NSScreen.screens.map { $0.frame.minX }.min() ?? 0
let frame = NSRect(x: left - 2000, y: -2000, width: 390, height: 820)
let panel = NSPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                    backing: .buffered, defer: false)
panel.isReleasedWhenClosed = false
panel.ignoresMouseEvents = true
panel.hidesOnDeactivate = false
let route = Route()
let host = NSHostingView(rootView: Reference(route: route))
host.wantsLayer = true
panel.contentView = host
panel.setFrame(frame, display: true)
precondition(!NSScreen.screens.contains { $0.frame.intersects(panel.frame) })
panel.orderFront(nil)

var capture = Capture(width: host.bounds.width)
var start = CACurrentMediaTime() + 0.4
let timer = Timer(timeInterval: 1 / 120, repeats: true) { _ in
    MainActor.assumeIsolated {
        let now = CACurrentMediaTime()
        guard now >= start else { return }
        if capture.traces.isEmpty || now - start >= 1 {
            if capture.traces.count == 6 {
                panel.orderOut(nil)
                panel.close()
                FileHandle.standardOutput.write(try! JSONEncoder().encode(capture))
                exit(0)
            }
            let push = route.path.isEmpty
            capture.traces.append(Trace(direction: push ? "push" : "pop"))
            start = now
            withAnimation { route.path = push ? [1] : [] }
        }
        guard let marker = route.marker, marker.window === panel,
              let layer = marker.layer?.presentation(), let root = host.layer?.presentation()
        else { return }
        let x = layer.convert(.zero as CGPoint, to: root).x
        guard x.isFinite else { return }
        capture.traces[capture.traces.count - 1].samples.append([now - start, x])
    }
}
RunLoop.main.add(timer, forMode: .common)
app.run()
