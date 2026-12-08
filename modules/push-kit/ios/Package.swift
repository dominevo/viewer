// swift-tools-version:5.9
import PackageDescription

// Pure-Swift core of the push kit. The iOS extensions compile the same files
// from `Core/`; this package exists so `swift test` runs on macOS without an
// Xcode project.
let package = Package(
  name: "PushKitCore",
  platforms: [.iOS(.v15), .macOS(.v12)],
  products: [
    .library(name: "PushKitCore", targets: ["PushKitCore"])
  ],
  targets: [
    .target(name: "PushKitCore", path: "Core"),
    .testTarget(
      name: "PushKitCoreTests",
      dependencies: ["PushKitCore"],
      path: "Tests",
      exclude: ["Fixtures/README.md"],
      resources: [.copy("Fixtures")]
    ),
  ]
)
