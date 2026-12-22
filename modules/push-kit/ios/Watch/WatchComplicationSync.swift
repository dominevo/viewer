import Foundation
import WidgetKit

/// Hands what the watch app reads to the complications (planning#1242 S3a): every tile answer is folded into the
/// snapshot in the App Group container, and the device complications reload only when something they draw changed.
/// The widget reads the same file and refreshes on its own; this is the app's half.
enum WatchComplicationSync {
  private static var now: Double { Date().timeIntervalSince1970 }

  private static func reload() {
    WidgetCenter.shared.reloadTimelines(ofKind: WatchComplicationKind.device)
    WidgetCenter.shared.reloadTimelines(ofKind: WatchComplicationKind.running)
  }

  /// The active hub changed (switched, paired, forgotten): every complication redraws from that hub's snapshot.
  static func reloadAll() {
    reload()
    WidgetCenter.shared.reloadTimelines(ofKind: WatchComplicationKind.talk)
    WidgetCenter.shared.reloadTimelines(ofKind: WatchComplicationKind.launcher)
  }

  /// One batch's answer: tiles replace their devices (an absent tile removes it); `unchanged` confirms the held ones.
  static func record(ids: [Int], answer: WatchBatchAnswer) {
    guard let store = WatchComplicationStore.appGroup() else { return }
    var changed = false
    store.update { snapshot in
      switch answer {
      case .tiles(let tiles, _): changed = snapshot.apply(ids: ids, tiles: tiles, now: now)
      case .unchanged: snapshot.touch(ids: ids, now: now)
      case .unauthorized, .unavailable: break
      }
    }
    if changed { reload() }
  }

  /// A tile a run handed back.
  static func record(tile: WatchTile) {
    guard case .device(let id) = tile.ref else { return }
    record(ids: [id], answer: .tiles([tile], revision: nil))
  }

  /// The walkie targets the hub listed, for the walkie complication's edit sheet; the complications redraw their names
  /// only when the list changed.
  static func record(talkTargets entries: [WalkieTargetEntry]) {
    guard let store = WatchComplicationStore.appGroup() else { return }
    let targets = entries.map { WatchTalkTarget(target: $0.target, name: $0.name) }
    var changed = false
    store.update { changed = $0.setTalkTargets(targets) }
    if changed { WidgetCenter.shared.reloadTimelines(ofKind: WatchComplicationKind.talk) }
  }

  /// The favourites and the listing order, for the device picker of the edit sheet.
  static func record(favourites: [Int], sections: WatchSections?) {
    guard let store = WatchComplicationStore.appGroup() else { return }
    store.update { snapshot in
      snapshot.setFavourites(favourites)
      if let sections { snapshot.setListed(sections.cameras + sections.devices) }
    }
  }
}
