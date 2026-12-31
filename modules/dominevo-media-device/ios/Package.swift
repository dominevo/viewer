// swift-tools-version:5.9
import PackageDescription

// The rules without Expo, UIKit or AVFoundation, so `swift test` runs on macOS with no Xcode project. The pod compiles
// `Core` and `Module` into one target.
let package = Package(
  name: "DominevoMediaDeviceCore",
  platforms: [.iOS(.v15), .macOS(.v13)],
  products: [.library(name: "DominevoMediaDeviceCore", targets: ["DominevoMediaDeviceCore"])],
  targets: [
    .target(name: "DominevoMediaDeviceCore", path: "Core"),
    .testTarget(name: "DominevoMediaDeviceCoreTests", dependencies: ["DominevoMediaDeviceCore"], path: "Tests"),
  ]
)
