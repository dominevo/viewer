import Foundation

/// The phone-to-watch half of the Watch complication designs (planning#1410). It lives in `Core` because the iPhone app's
/// pod compiles `Core`, `Walkie` and `Module` only (no `WatchCore`), and the phone is the side that queues the list; the
/// watch app compiles `Core` too, so it decodes with the same type. The watch-only half (fitting, resolving, the tap) is
/// `WatchDesignList` in `WatchCore`.
public enum WatchDesignSync {
  /// The `transferUserInfo` kind that carries the list to the watch.
  public static let watchKind = "watch-designs"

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

  /// Whether the list to send differs from the last one queued by this process (nil: nothing sent yet, so the first
  /// call always sends, an empty list included: it clears what a previous list left on the watch).
  public static func changed(_ next: [WidgetDesign], since last: [WidgetDesign]?) -> Bool { last != next }
}
