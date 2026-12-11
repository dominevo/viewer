// swift-tools-version:5.9
import PackageDescription

// Pure-Swift core of the significant-location module. `swift test` runs it on macOS without an Xcode project.
let package = Package(
  name: "SignificantLocationCore",
  platforms: [.iOS(.v15), .macOS(.v12)],
  products: [
    .library(name: "SignificantLocationCore", targets: ["SignificantLocationCore"])
  ],
  targets: [
    .target(name: "SignificantLocationCore", path: "Core"),
    .testTarget(name: "SignificantLocationCoreTests", dependencies: ["SignificantLocationCore"], path: "Tests"),
  ]
)
