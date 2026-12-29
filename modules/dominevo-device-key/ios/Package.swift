// swift-tools-version:5.9
import PackageDescription

// The part without Expo, so `swift test` runs on macOS with no Xcode project. The pod compiles `Core` and `Module`
// into one target; an extension or the watch app can compile `Core` as it is.
let package = Package(
  name: "DominevoDeviceKeyCore",
  platforms: [.iOS(.v15), .macOS(.v13), .watchOS(.v9)],
  products: [.library(name: "DominevoDeviceKeyCore", targets: ["DominevoDeviceKeyCore"])],
  targets: [
    .target(name: "DominevoDeviceKeyCore", path: "Core"),
    .testTarget(name: "DominevoDeviceKeyCoreTests", dependencies: ["DominevoDeviceKeyCore"], path: "Tests"),
  ]
)
