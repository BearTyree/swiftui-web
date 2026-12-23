// Run on macOS 14+ with the Swift command line tools.
// swift tools/SpringReference.swift > test/fixtures/springs.json
import Foundation
import SwiftUI

enum Kind: String {
    case smooth, snappy, bouncy, duration, physical
}

func capture(
    _ kind: Kind, _ options: [String: Double] = [:],
    from: Double = 0, to: Double = 1, initialVelocity: Double = 0
) -> [String: Any] {
    let duration = options["duration"] ?? 0.5
    let extraBounce = options["extraBounce"] ?? 0
    let spring: SwiftUI.Spring
    switch kind {
    case .smooth:
        spring = options.isEmpty ? .smooth : .smooth(duration: duration, extraBounce: extraBounce)
    case .snappy:
        spring = options.isEmpty ? .snappy : .snappy(duration: duration, extraBounce: extraBounce)
    case .bouncy:
        spring = options.isEmpty ? .bouncy : .bouncy(duration: duration, extraBounce: extraBounce)
    case .duration:
        spring = Spring(duration: duration, bounce: options["bounce"]!)
    case .physical:
        spring = Spring(mass: options["mass"] ?? 1, stiffness: options["stiffness"]!,
                        damping: options["damping"]!, allowOverDamping: true)
    }

    func value(_ time: Double) -> Double {
        spring.value(fromValue: from, toValue: to, initialVelocity: initialVelocity, time: time)
    }

    // Include common frame intervals, off-frame times, and the tail past perceptual duration.
    let frames = [0.0, 1 / 240.0, 1 / 120.0, 1 / 60.0, 1 / 30.0, 0.073, 0.137, 0.211]
    let multiples = [0.125, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 10, 20, 32]
    let times = Set(frames + multiples.map { $0 * spring.duration }).sorted()
    let samples = times.map { time in
        let velocity = spring.velocity(fromValue: from, toValue: to,
                                       initialVelocity: initialVelocity, time: time)
        var sample = ["time": time, "value": value(time), "velocity": velocity]
        if spring.bounce < 0 && time > 0 {
            // Independently check the overdamped velocity against a five-point derivative.
            let h = spring.duration * 0.0001
            let inner = value(time + h) - value(time - h)
            let outer = value(time + 2 * h) - value(time - 2 * h)
            sample["slope"] = (8 * inner - outer) / (12 * h)
        }
        return sample
    }
    return [
        "kind": kind.rawValue, "options": options, "from": from, "to": to,
        "initialVelocity": initialVelocity, "samples": samples,
        "constants": ["mass": spring.mass, "stiffness": spring.stiffness,
                      "damping": spring.damping, "duration": spring.duration, "bounce": spring.bounce],
    ]
}

let cases = [
    capture(.smooth),
    capture(.snappy),
    capture(.bouncy),
    capture(.smooth, ["duration": 0.46, "extraBounce": -0.22], from: 1, to: 0),
    capture(.snappy, ["duration": 0.32, "extraBounce": 0.12], from: -32, to: 208, initialVelocity: -480),
    capture(.bouncy, ["duration": 0.72, "extraBounce": -0.1], from: 24, to: 24, initialVelocity: 60),
    capture(.duration, ["duration": 0.25, "bounce": 0], from: 320, to: -64, initialVelocity: 1200),
    capture(.duration, ["duration": 0.61, "bounce": 0.79], from: -2, to: 0.4, initialVelocity: 7.5),
    capture(.duration, ["duration": 0.4, "bounce": -0.5], from: 10, to: 15, initialVelocity: -3),
    capture(.physical, ["mass": 3, "stiffness": 105, "damping": 11], from: 100, to: -20, initialVelocity: -40),
    capture(.physical, ["mass": 2, "stiffness": 128, "damping": 32], initialVelocity: 4),
    capture(.physical, ["mass": 2, "stiffness": 128, "damping": 44], from: 40, to: -20, initialVelocity: 30),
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
