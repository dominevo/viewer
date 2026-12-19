import Foundation
import os

/// The favourites on the watch (planning#1242 S2): the phone's list, kept across launches, with the watch's own edits
/// shown at once and queued for the phone (`transferUserInfo`: delivered in order, even when the phone app is not
/// running). The decisions are `WatchFavouritesState`'s. Logs carry a count, never a name or an id.
@MainActor
final class WatchFavouritesModel: ObservableObject {
  static let shared = WatchFavouritesModel()
  private static let storeKey = "watch.favourites.v1"
  private let log = Logger(subsystem: "watchprobe", category: "home")
  @Published private(set) var state: WatchFavouritesState

  /// False for a preview list (the row gallery): edits change the list in memory only, never the stored list or the phone.
  private let synced: Bool

  init() {
    state = Self.load()
    synced = true
  }

  #if DEBUG
    /// A list that lives in memory (the row gallery): `ids` are the favourites, nothing is read or written elsewhere.
    init(preview ids: [Int]) {
      var preview = WatchFavouritesState()
      preview.receive(WatchFavouritesSnapshot(ids: ids, applied: []), now: Self.now)
      state = preview
      synced = false
    }
  #endif

  private static var now: Double { Date().timeIntervalSince1970 }

  private static func load() -> WatchFavouritesState {
    guard let data = UserDefaults.standard.data(forKey: storeKey),
      let state = try? JSONDecoder().decode(WatchFavouritesState.self, from: data)
    else { return WatchFavouritesState() }
    return state
  }

  private func persist() {
    if let data = try? JSONEncoder().encode(state) { UserDefaults.standard.set(data, forKey: Self.storeKey) }
  }

  /// The list to show: the phone's with the unacknowledged edits on top.
  var ids: [Int] { state.merged(now: Self.now) }

  /// The cameras the phone renamed, by device id (persisted with the list).
  var names: [Int: String] { state.names }

  /// The phone's saved camera order (persisted with the list).
  var cameraOrder: [Int] { state.order }

  /// The name to draw for a tile: the phone's override for a camera, else the hub's.
  func displayName(_ tile: WatchTile) -> String { WatchCameraNames.display(tile, names: state.names) }

  func isFavourite(_ deviceId: Int) -> Bool { state.isFavourite(deviceId, now: Self.now) }

  func toggle(_ deviceId: Int) {
    let edit = state.toggle(deviceId, editId: UUID().uuidString, now: Self.now)
    guard synced else { return }
    persist()
    ProbeLink.shared.sendFavouriteEdit(WatchFavourites.encode(edit))
    log.notice("favourite edit on \(edit.on, privacy: .public) pending \(self.state.pending.count, privacy: .public)")
  }

  func receive(_ snapshot: WatchFavouritesSnapshot) {
    state.receive(snapshot, now: Self.now)
    persist()
    log.notice("favourites received count \(snapshot.ids.count, privacy: .public) pending \(self.state.pending.count, privacy: .public)")
  }
}
