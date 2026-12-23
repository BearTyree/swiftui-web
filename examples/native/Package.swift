// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Parks",
    platforms: [.macOS(.v15), .iOS(.v18)],
    targets: [
        .executableTarget(name: "Parks"),
        .testTarget(name: "ParksTests", dependencies: ["Parks"])
    ]
)
