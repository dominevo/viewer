// swift-tools-version:5.9
import PackageDescription

// For `swift test` on a computer. The app does not build this package.
let package = Package(
  name: "LiveCall",
  platforms: [.macOS(.v13), .iOS(.v16)],
  // For the packages beside this one that share the protocol and the carriers.
  products: [
    .library(name: "LiveCallCore", targets: ["LiveCallCore"]),
    .library(name: "LiveCallCarriers", targets: ["LiveCallCarriers"]),
  ],
  targets: [
    .target(name: "LiveCallCore", path: "Core"),
    .target(name: "LiveCallCarriers", dependencies: ["LiveCallCore"], path: "Carriers"),
    .target(name: "LiveCallAudio", dependencies: ["LiveCallCore"], path: "Audio"),
    // The owner of an answered call. No AVFoundation: its audio comes from outside, behind `CallAudio`.
    .target(name: "LiveCallOwner", dependencies: ["LiveCallCore", "LiveCallCarriers"], path: "Call"),
    // A call to the bench. `WebRTC` is not here: libwebrtc has the audio device only for a phone and its simulator.
    .target(name: "LiveCallTrial", dependencies: ["LiveCallCore", "LiveCallCarriers"], path: "Trial", sources: ["TrialCall.swift"]),
    .testTarget(
      name: "LiveCallTests", dependencies: ["LiveCallCore", "LiveCallCarriers", "LiveCallAudio", "LiveCallOwner", "LiveCallTrial"], path: "Tests"),
  ]
)
