import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The designs the Watch complication draws (planning#1410). The phone owns the designs; the watch has no hub document of
/// its own to read them from, so the phone queues the ones a watch face can draw over the phone-to-watch channel (like the
/// calendar choice, planning#1408) and the watch app stores them, in the same file format and App Group file the phone's
/// widget reads (`WidgetDesignStore`), in the watch's own container.
public enum WatchDesignList {
  /// The `transferUserInfo` kind that carries the list to the watch.
  public static let watchKind = "watch-designs"

  /// The WidgetKit kind of the design complication; the watch app reloads its timelines when a list arrives.
  public static let widgetKind = "DominevoWatchDesign"

  /// The size classes a watch face draws.
  public static let families: Set<WidgetSizeClass> = [.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner]

  /// A design the watch can draw at least one family of.
  public static func drawable(_ design: WidgetDesign) -> Bool { design.families.contains { families.contains($0) } }

  /// What the phone sends: only the designs a watch face can draw (a Home Screen design means nothing there), in the
  /// list's own order. The slot is not sent: the watch reads the hub with its own credential.
  public static func forWatch(_ list: WidgetDesignList) -> [WidgetDesign] { list.designs.filter(drawable) }

  /// The queued message; nil when the list cannot be encoded.
  public static func body(_ designs: [WidgetDesign]) -> [String: Any]? {
    guard let data = WidgetDesignList(designs: designs).encode(), let json = String(data: data, encoding: .utf8) else { return nil }
    return ["kind": watchKind, "designs": json]
  }

  /// The list a watch received; nil when the body is not one or the list cannot be read.
  public static func decode(_ body: [String: Any]) -> WidgetDesignList? {
    guard body["kind"] as? String == watchKind, let json = body["designs"] as? String else { return nil }
    return WidgetDesignList.decode(Data(json.utf8))
  }

  /// A design a family of the face can draw: only a design that offers THAT family.
  public static func fits(_ design: WidgetDesign, family: WidgetSizeClass) -> Bool { design.families.contains(family) }

  /// The designs offered for a family, in the list's order.
  public static func fitting(_ designs: [WidgetDesign], family: WidgetSizeClass) -> [WidgetDesign] {
    designs.filter { fits($0, family: family) }
  }

  /// What a complication of `family` draws. With nothing picked it suggests the first design that fits the family; a
  /// pick that is gone, or that does not offer the family, is the pick-again state (never another design drawn instead).
  public static func resolve(read: WidgetDesignRead?, pickedId: String?, family: WidgetSizeClass) -> WidgetDesignPick {
    let suggested = pickedId ?? read?.list.flatMap { fitting($0.designs, family: family).first?.id }
    let pick = WidgetDesignPick.resolve(read: read, pickedId: suggested)
    if case .picked(let design) = pick, !fits(design, family: family) { return .gone }
    return pick
  }

  /// The tap of a design on a face, mirroring the phone's `WidgetDeepLink.url(for:)`: a complication carries one URL and
  /// cannot run anything, so open-device, open-camera-live (the watch has no camera route, only the device page) and
  /// primary-action (where the confirm of a guarded one lives) open the device in the watch app; open-app opens the home.
  public static func tapTarget(_ design: WidgetDesign) -> WatchDeepLink.Target {
    guard let id = design.primaryDeviceId, id > 0 else { return .home }
    switch design.tap {
    case .openDevice, .openCameraLive, .primaryAction: return .device(id)
    case .openApp: return .home
    }
  }

  /// The round families draw their content centred in the canvas; the wide ones start at the leading edge.
  public static func centred(_ family: WidgetSizeClass) -> Bool { family == .accessoryCircular || family == .accessoryCorner }

  /// Whether the list to send differs from the last one queued by this process (nil: nothing sent yet, so the first
  /// call always sends, an empty list included: it clears what a previous list left on the watch).
  public static func changed(_ next: [WidgetDesign], since last: [WidgetDesign]?) -> Bool { last != next }
}
