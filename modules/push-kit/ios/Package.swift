// swift-tools-version:5.9
import PackageDescription

// Pure-Swift core of the push kit. The iOS extensions compile the same files
// from `Core/`; this package exists so `swift test` runs on macOS without an
// Xcode project.
let package = Package(
  name: "PushKitCore",
  platforms: [.iOS(.v15), .macOS(.v13)],
  products: [
    .library(name: "PushKitCore", targets: ["PushKitCore"]),
    .library(name: "WatchCore", targets: ["WatchCore"]),
  ],
  targets: [
    .target(name: "PushKitCore", path: "Core"),
    // The pure half of the watch (credential, long look); the watch app compiles the same folder next to `Core`,
    // so WatchCore imports PushKitCore only where it is a separate module (`canImport`).
    .target(name: "WatchCore", dependencies: ["PushKitCore"], path: "WatchCore"),
    // The widgets' one SwiftUI host, compiled on macOS so the render harness can draw it; the widget extension compiles
    // the same folder next to `Core`.
    .target(name: "WidgetViews", dependencies: ["PushKitCore"], path: "WidgetViews"),
    // The notification's content area: ONE file of the content extension (the rest is UIKit), compiled here so the render
    // harness can draw the very view the extension shows.
    .target(
      name: "NotificationContentHost", dependencies: ["WidgetViews", "PushKitCore"], path: "ContentExtension",
      sources: ["NotificationContentView.swift", "AskBlockView.swift", "AlarmButtonsView.swift"]),
    // The same for the watch: the views of the notification that need nothing of the watch itself.
    .target(
      name: "WatchContentHost", dependencies: ["WidgetViews", "WatchCore", "PushKitCore"], path: ".",
      sources: [
        "Watch/WatchContentView.swift", "Watch/WatchAlarmView.swift", "Watch/WatchActionsView.swift",
        "Watch/WatchReviewView.swift", "WatchUI/CatalogGlyph.swift", "WatchUI/WatchPalette.swift",
      ]),
    .testTarget(
      name: "WidgetRenderTests",
      dependencies: ["WidgetViews", "NotificationContentHost", "WatchContentHost", "PushKitCore", "WatchCore"],
      path: "WidgetRenderTests"),
    .testTarget(name: "WatchCoreTests", dependencies: ["WatchCore", "PushKitCore"], path: "WatchCoreTests"),
    .testTarget(
      name: "PushKitCoreTests",
      dependencies: ["PushKitCore"],
      path: "Tests",
      exclude: ["Fixtures/README.md"],
      resources: [.copy("Fixtures")]
    ),
  ]
)
