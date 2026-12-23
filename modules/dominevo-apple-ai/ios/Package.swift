// swift-tools-version:5.9
import PackageDescription

// The module without Expo, so `swift test` runs on macOS with no Xcode project. `Core` is the logic over
// protocols (the tests drive it with fakes); `System` puts the two system frameworks behind those protocols. The
// pod compiles both folders, and `Module`, into one target.
let package = Package(
  name: "DominevoAppleAi",
  platforms: [.iOS(.v15), .macOS(.v13)],
  products: [
    .library(name: "DominevoAppleAiCore", targets: ["DominevoAppleAiCore"]),
    .library(name: "DominevoAppleAiSystem", targets: ["DominevoAppleAiSystem"]),
  ],
  targets: [
    .target(name: "DominevoAppleAiCore", path: "Core"),
    .target(name: "DominevoAppleAiSystem", dependencies: ["DominevoAppleAiCore"], path: "System"),
    // One test target for both: the tests of `System` reuse the fakes of `Core`.
    .testTarget(name: "DominevoAppleAiCoreTests", dependencies: ["DominevoAppleAiCore", "DominevoAppleAiSystem"], path: "Tests"),
  ]
)
