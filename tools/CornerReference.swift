// Run on macOS 13+ with the Swift command line tools.
// swift tools/CornerReference.swift > test/fixtures/corners.json
import Foundation
import SwiftUI

func capture(
    _ width: CGFloat, _ height: CGFloat, _ radius: CGFloat,
    _ style: RoundedCornerStyle = .continuous, inset: CGFloat = 0,
    uneven: RectangleCornerRadii? = nil
) -> [String: Any] {
    var options: [String: Any] = [
        "width": width, "height": height, "inset": inset,
        "style": style == .continuous ? "continuous" : "circular",
    ]
    let bounds = CGRect(x: 0, y: 0, width: width, height: height)
    let path: Path
    if let r = uneven {
        options["cornerRadii"] = [
            "topLeading": r.topLeading, "bottomLeading": r.bottomLeading,
            "topTrailing": r.topTrailing, "bottomTrailing": r.bottomTrailing,
        ]
        path = UnevenRoundedRectangle(cornerRadii: r, style: style).inset(by: inset).path(in: bounds)
    } else {
        options["cornerRadius"] = radius
        path = RoundedRectangle(cornerRadius: radius, style: style).inset(by: inset).path(in: bounds)
    }

    // Save the start, both controls and end of each cubic in drawing order.
    var p = CGPoint.zero
    var cubics: [[CGFloat]] = []
    path.forEach { element in
        switch element {
        case let .move(to), let .line(to): p = to
        case let .curve(to, a, b):
            if p != to { cubics.append([p.x, p.y, a.x, a.y, b.x, b.y, to.x, to.y]) }
            p = to
        case .closeSubpath: break
        default: fatalError("Unexpected SwiftUI corner path element")
        }
    }
    return ["options": options, "cubics": cubics]
}

let cases = [
    capture(240, 140, 24),                 // unconstrained
    capture(60, 50, 20),                   // compressed on both axes
    capture(120, 40, 20),                  // compressed on one axis
    capture(48, 48, 250),                  // saturated radius
    capture(120, 72, 24, inset: 3.5),
    capture(100, 50, 0, uneven: .init(
        topLeading: 30, bottomLeading: 14, bottomTrailing: 12, topTrailing: 20)),
    capture(50, 80, 0, uneven: .init(
        topLeading: 60, bottomLeading: 70, bottomTrailing: 1, topTrailing: 30)),
    capture(240, 140, 24, .circular),
    capture(80, 40, 0, .circular, inset: 3, uneven: .init(
        topLeading: 35, bottomLeading: 12, bottomTrailing: 3, topTrailing: 45)),
]
let process = ProcessInfo.processInfo
let sdk = URL(fileURLWithPath: process.environment["SDKROOT"]!).appendingPathComponent("SDKSettings.json")
let settings = try JSONSerialization.jsonObject(with: Data(contentsOf: sdk)) as! [String: Any]
let fixture: [String: Any] = [
    "sdk": settings["DisplayName"] as! String,
    "runtime": process.operatingSystemVersionString,
    "cases": cases,
]
let json = try JSONSerialization.data(withJSONObject: fixture, options: [.prettyPrinted, .sortedKeys])
print(String(decoding: json, as: UTF8.self))
