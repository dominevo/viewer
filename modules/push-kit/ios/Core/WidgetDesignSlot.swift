import Foundation

/// The slot of the phone a design widget sits in, by its widget family (planning#1653): the Home Screen's three sizes and the Lock
/// Screen's three shapes. A design is offered, and drawn, only in a family it lists; one that lists several keeps all of them.
/// The Watch has its own rule (`WatchDesignList.fits`): a round face is stricter.
public enum WidgetDesignSlot {
  /// A design of the phone that offers the family. It may carry the drawing of a family it does not offer, so its families
  /// decide and never the trees it has.
  public static func fits(_ design: WidgetDesign, family: WidgetSizeClass) -> Bool {
    design.isOnPhone && family.lookup.contains { design.families.contains($0) }
  }

  /// What the picker of a slot lists, in the list's order.
  public static func offered(_ designs: [WidgetDesign], family: WidgetSizeClass) -> [WidgetDesign] {
    designs.filter { fits($0, family: family) }
  }

  /// What a widget of `family` draws. The pick made in this family's own list decides alone: one that was deleted asks to choose,
  /// and no older pick is drawn in its place. With none, as in a widget that was resized, it is the first pick that offers the
  /// family: the other families', which are newer, then the one the widget was placed with.
  public static func resolve(read: WidgetDesignRead?, picks: WidgetDesignPicks, family: WidgetSizeClass) -> WidgetDesignPick {
    if let own = picks.own(family) { return resolve(read: read, pickedId: own, family: family) }
    let others = picks.elsewhere(than: family)
    for id in others {
      let pick = resolve(read: read, pickedId: id, family: family)
      if case .picked = pick { return pick }
    }
    return resolve(read: read, pickedId: others.first, family: family)
  }

  /// What one pick draws in `family`; a design made for another slot asks to choose one, never a drawing that was not meant for it.
  public static func resolve(read: WidgetDesignRead?, pickedId: String?, family: WidgetSizeClass) -> WidgetDesignPick {
    let pick = WidgetDesignPick.resolve(read: read, pickedId: pickedId)
    if case .picked(let design) = pick, !fits(design, family: family) { return .otherSlot }
    return pick
  }
}

/// The design ids a widget's configuration holds (planning#1653). Each family has its own list, so its own pick; the system keeps
/// them all when a widget is resized, and shows only the one of the size it has.
public struct WidgetDesignPicks: Equatable, Sendable {
  /// The pick of a widget placed before each family had its own list.
  public let placed: String?
  /// In the order a resized widget looks for one that offers its new size.
  private let families: [WidgetSizeClass]
  private let ids: [WidgetSizeClass: String]

  public init(
    placed: String?, small: String? = nil, medium: String? = nil, large: String? = nil, circular: String? = nil,
    rectangular: String? = nil, inline: String? = nil, corner: String? = nil
  ) {
    let all: [(WidgetSizeClass, String?)] = [
      (.small, small), (.medium, medium), (.large, large), (.accessoryCircular, circular), (.accessoryRectangular, rectangular),
      (.accessoryInline, inline), (.accessoryCorner, corner),
    ]
    self.placed = placed
    families = all.map(\.0)
    ids = Dictionary(uniqueKeysWithValues: all.compactMap { family, id in id.map { (family, $0) } })
  }

  /// The pick made in this family's own list.
  public func own(_ family: WidgetSizeClass) -> String? { ids[family] }

  /// The picks a family with none of its own falls back to, in order.
  func elsewhere(than family: WidgetSizeClass) -> [String] {
    families.filter { $0 != family }.compactMap { ids[$0] } + [placed].compactMap { $0 }
  }
}
