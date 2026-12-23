import Foundation

/// The wait for an arrow's intent (the calendar's period change) is shown by dimming the calendar's content with
/// `invalidatableContent`. That modifier dims while ANY intent of the widget runs, so a design that also has a button
/// running a device command would dim its calendar for that command (and the reverse): such a design keeps only the
/// tapped control's own pending look.
public enum WidgetPendingLook {
  public static func calendarContentMayDim(_ design: WidgetDesign) -> Bool {
    guard design.tap != .primaryAction, !design.sources.contains(where: { $0.kind == .deviceTiles || $0.kind == .running }) else { return false }
    return !design.sizes.values.contains { runsIntent($0) }
  }

  private static func runsIntent(_ node: WidgetNode) -> Bool {
    switch node {
    case .tagged(_, let inner): return runsIntent(inner)
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.contains(where: runsIntent)
    case .list(_, _, _, _, _, _, _, let item, let overflow, let empty):
      return [item, overflow, empty].compactMap { $0 }.contains(where: runsIntent)
    case .gauge(_, _, _, _, let center, _, _): return center.map(runsIntent) ?? false
    case .button(let action, _, let child): return action == .deviceRun || runsIntent(child)
    case .controls, .deviceTile: return true
    default: return false
    }
  }
}
