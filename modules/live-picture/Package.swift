// swift-tools-version:5.9
import PackageDescription

// For `swift test` on a computer. The app does not build this package.
let liveCallCore = Target.Dependency.product(name: "LiveCallCore", package: "ios")
let liveCallCarriers = Target.Dependency.product(name: "LiveCallCarriers", package: "ios")

let package = Package(
  name: "LivePicture",
  platforms: [.macOS(.v13), .iOS(.v16)],
  // The protocol, the carriers and the hub's certificate check are live-call's, and stay there.
  dependencies: [.package(path: "../live-call/ios")],
  targets: [
    // Rules only: Foundation, no clock, no timer, no screen. The same code is meant for a notification extension.
    .target(name: "LivePictureCore", dependencies: [liveCallCore], path: "ios/Core"),
    // Sample buffers, the display layer, the sound renderer and the owner of one view. No UIKit.
    .target(name: "LivePictureRender", dependencies: ["LivePictureCore", liveCallCore, liveCallCarriers], path: "ios/Render"),
    // A generated camera behind a carrier, and the measurement.
    .target(
      name: "LivePictureTrial", dependencies: ["LivePictureCore", "LivePictureRender", liveCallCore, liveCallCarriers], path: "ios/Trial",
      exclude: ["App", "Mac"]),
    .testTarget(
      name: "LivePictureTests", dependencies: ["LivePictureCore", "LivePictureRender", "LivePictureTrial", liveCallCore, liveCallCarriers],
      path: "ios/Tests"),
  ]
)
