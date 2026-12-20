// swift-tools-version: 6.0
// What the Apple apps share: the core (Rust, linked in), the scene of a view and its canvas.
import PackageDescription

let package = Package(
  name: "DrillgramKit",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "DrillgramKit", targets: ["DrillgramKit"])],
  targets: [
    // apps/apple/bin/build-core builds it.
    .binaryTarget(name: "DrillgramCore", path: "../build/DrillgramCore.xcframework"),
    .target(name: "DrillgramKit", dependencies: ["DrillgramCore"]),
    .testTarget(name: "DrillgramKitTests", dependencies: ["DrillgramKit"]),
  ]
)
