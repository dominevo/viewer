import Foundation

/// The slot of the phone a design widget sits in, by its widget family (planning#1653): the Home Screen's three sizes and the Lock
/// Screen's three shapes. A design is offered, and drawn, only in a family it lists; one that lists several keeps all of them.
/// The Watch has its own rule (`WatchDesignList.fits`): a round face is stricter.
public enum WidgetDesignSlot {
  /// A design may carry the drawing of a family it does not offer, so its families decide and never the trees it has.
  public static func fits(_ design: WidgetDesign, family: WidgetSizeClass) -> Bool {
    family.lookup.contains { design.families.contains($0) }
  }

  /// What the picker of a slot lists, in the list's order.
  public static func offered(_ designs: [WidgetDesign], family: WidgetSizeClass) -> [WidgetDesign] {
    designs.filter { $0.isOnPhone && fits($0, family: family) }
  }

  /// What a widget of `family` draws; a design made for another slot asks to choose one, never a drawing that was not meant for it.
  public static func resolve(read: WidgetDesignRead?, pickedId: String?, family: WidgetSizeClass) -> WidgetDesignPick {
    let pick = WidgetDesignPick.resolve(read: read, pickedId: pickedId)
    if case .picked(let design) = pick, !fits(design, family: family) { return .otherSlot }
    return pick
  }

  /// The pick made in the slot's own list, else the one a widget was placed with before each slot had a list.
  public static func pickedId(slot: String?, placed: String?) -> String? { slot ?? placed }
}
