import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The watch half of the designs the Watch complication draws (planning#1410). What the phone queues and the watch decodes
/// (`forWatch`, `body`, `decode`, `changed`) is `WatchDesignSync` in `Core`, which the iPhone pod compiles; this is what only
/// the watch app and its widget need: fitting a design to a face family, resolving the pick, the tap.
public enum WatchDesignList {
  /// The WidgetKit kind of the design complication; the watch app reloads its timelines when a list arrives.
  public static let widgetKind = "DominevoWatchDesign"

  /// A design a family of the face can draw: a watch design that offers THAT family and, on a round family, draws something
  /// a round face can show (`roundLegible`).
  public static func fits(_ design: WidgetDesign, family: WidgetSizeClass) -> Bool {
    guard design.place == .watch, design.families.contains(family) else { return false }
    // A system widget has no tree: it has a face for every family (`SystemFaces`).
    guard centred(family), !design.isSystem else { return true }
    return design.tree(for: family).map(roundLegible) ?? false
  }

  /// What a circular or corner face can show: a plain value or icon, a gauge that is a ring or an arc, or a toggle. A bar, a
  /// zones strip, a chart or anything laid out in rows is too small to read there, so such a tree is not offered.
  static func roundLegible(_ node: WidgetNode) -> Bool {
    switch node {
    case .stack(_, _, _, _, let children): return children.allSatisfy(roundLegible)
    case .spacer, .text, .icon, .value: return true
    case .gauge(_, let style, _, _, let center, _, _):
      return (style == .ring || style == .full) && (center.map(roundLegible) ?? true)
    case .button(let action, _, let child): return action == .deviceRun && roundLegible(child)
    default: return false
    }
  }

  /// The designs offered for a family, in the list's order.
  public static func fitting(_ designs: [WidgetDesign], family: WidgetSizeClass) -> [WidgetDesign] {
    designs.filter { fits($0, family: family) }
  }

  /// The gallery's ready-made suggestions. They are never told the slot they are shown for, so a watch whose editor can pick the
  /// design (`editable`) gets none: the editor's list is of one slot. An older watch has nothing else to pick from.
  public static func recommended(_ designs: [WidgetDesign], editable: Bool) -> [WidgetDesign] {
    editable ? [] : designs.filter { $0.place == .watch }
  }

  /// What a complication of `family` draws. With nothing picked it suggests the first design that fits the family; a
  /// pick that is gone, or that does not offer the family, is the pick-again state (never another design drawn instead).
  public static func resolve(read: WidgetDesignRead?, pickedId: String?, family: WidgetSizeClass) -> WidgetDesignPick {
    let suggested = pickedId ?? read?.list.flatMap { fitting($0.designs, family: family).first?.id }
    let pick = WidgetDesignPick.resolve(read: read, pickedId: suggested)
    if case .picked(let design) = pick, !fits(design, family: family) { return .gone }
    return pick
  }

  /// The pick made in the family's own list, else the one the complication was placed with. A complication is never resized, so the
  /// other families' picks are not looked at.
  public static func resolve(read: WidgetDesignRead?, picks: WidgetDesignPicks, family: WidgetSizeClass) -> WidgetDesignPick {
    resolve(read: read, pickedId: picks.own(family) ?? picks.placed, family: family)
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
  public static func centred(_ family: WidgetSizeClass) -> Bool { family.isRound }
}
