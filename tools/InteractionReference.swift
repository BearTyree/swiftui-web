// xcrun --sdk macosx swift tools/InteractionReference.swift > test/fixtures/interaction.json
// --frames uses the browser's actual elapsed times for each leg. No native UI is opened.
import Foundation
import SwiftUI

struct Frame: Encodable {
    let time, value, velocity, acceleration: Double
}

struct Leg: Encodable {
    let to: Double
    let frames: [Frame]
}

struct Release: Encodable {
    let from, initialVelocity: Double
    let legs: [Leg]
}

struct Fixture: Encodable {
    let runtime: String
    let duration: Double
    let releases: [Release]
}

let duration = 0.5
let spring = SwiftUI.Spring.snappy(duration: duration)
let observed: [[[Double]]]? = CommandLine.arguments.contains("--frames")
    ? try JSONDecoder().decode([[[Double]]].self, from: FileHandle.standardInput.readDataToEndOfFile())
    : nil

func trajectory(_ index: Int, from: Double, velocity: Double, targets: [Double]) -> Release {
    var x = from, v = velocity
    var legs: [Leg] = []
    for (i, to) in targets.enumerated() {
        let times = observed?[index][i] ?? ([0, 1.0/120, 1.0/60, 0.049, 0.092, 0.137]
            + (i == targets.count - 1 ? [0.211, 0.333, 0.502] : []))
        func speed(_ t: Double) -> Double {
            spring.velocity(fromValue: x, toValue: to, initialVelocity: v, time: t)
        }
        let frames = times.map { time in
            // One-sided five-point derivative of SwiftUI velocity, also valid at release.
            let h = 0.00002
            let slope = (-25 * speed(time) + 48 * speed(time + h) - 36 * speed(time + 2*h)
                         + 16 * speed(time + 3*h) - 3 * speed(time + 4*h)) / (12*h)
            let value = spring.value(fromValue: x, toValue: to, initialVelocity: v, time: time)
            return Frame(time: time, value: value, velocity: speed(time), acceleration: slope)
        }
        legs.append(Leg(to: to, frames: frames))
        // Change target immediately after drawing the final sample of this leg.
        x = frames.last!.value
        v = frames.last!.velocity
    }
    return Release(from: from, initialVelocity: velocity, legs: legs)
}

let fixture = Fixture(runtime: ProcessInfo.processInfo.operatingSystemVersionString,
                      duration: duration, releases: [
    trajectory(0, from: 0, velocity: 0, targets: [1]),
    trajectory(1, from: 0.24, velocity: 2.8, targets: [1, 0]),
    trajectory(2, from: 0.71, velocity: -3.6, targets: [0, 1]),
])
let encoder = JSONEncoder()
encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
print(String(decoding: try encoder.encode(fixture), as: UTF8.self))
