import Foundation
import os

/// The favourites on the watch (planning#1242 S2): the phone's list, kept across launches, with the watch's own edits
/// shown at once and queued for the phone (`transferUserInfo`: delivered in order, even when the phone app is not
/// running). The decisions are `WatchFavouritesState`'s. Logs carry a count, never a name or an id.
@MainActor
final class WatchFavouritesModel: ObservableObject {
  static let shared = WatchFavouritesModel()
  private static let storeKey = "watch.favourites.v2"
  private static let legacyStoreKey = "watch.favourites.v1"
  private let log = Logger(subsystem: "watchprobe", category: "home")
  /// One list per hub, by the id the phone knows the hub by: a device id of one hub is never another hub's favourite.
  @Published private(set) var book: WatchFavouritesBook
  /// The hub the app shows: its record's id and the phone's id for it (nil when the record names none: then only the
  /// list carried over from the old version, bound to that record, can show).
  private var activeHubId: String?
  private var activeKey: String?

  /// The list of the hub the app shows.
  var state: WatchFavouritesState {
    activeHubId.flatMap { book.state(phoneKey: activeKey, hubId: $0) } ?? WatchFavouritesState()
  }

  /// False for a preview list (the row gallery): edits change the list in memory only, never the stored list or the phone.
  private let synced: Bool

  init() {
    book = Self.load()
    synced = true
  }

  #if DEBUG
    /// A list that lives in memory (the row gallery): `ids` are the favourites, nothing is read or written elsewhere.
    init(preview ids: [Int]) {
      var preview = WatchFavouritesBook()
      preview.receive(WatchFavouritesSnapshot(ids: ids, applied: []), now: Self.now)
      book = preview
      activeHubId = "preview"
      activeKey = ""
      synced = false
    }
  #endif

  private static var now: Double { Date().timeIntervalSince1970 }

  private static func load() -> WatchFavouritesBook {
    if let data = UserDefaults.standard.data(forKey: storeKey), let book = try? JSONDecoder().decode(WatchFavouritesBook.self, from: data) {
      return book
    }
    // First launch with hubs: the one list the old version kept is carried over into its own read-only slot (bound to the
    // migrated record on the first follow), then the old key is gone.
    let old = UserDefaults.standard.data(forKey: legacyStoreKey)
    UserDefaults.standard.removeObject(forKey: legacyStoreKey)
    guard let old, let state = try? JSONDecoder().decode(WatchFavouritesState.self, from: old) else { return WatchFavouritesBook() }
    let book = WatchFavouritesBook(legacy: state)
    if let data = try? JSONEncoder().encode(book) { UserDefaults.standard.set(data, forKey: storeKey) }
    return book
  }

  /// The hub the app shows changed (or was paired): the list that follows it.
  func follow(hubId: String?, phoneKey: String?, sole: Bool) {
    if let hubId {
      var next = book
      let edits = next.follow(hubId: hubId, phoneKey: phoneKey, sole: sole)
      if next != book {
        book = next
        persist()
      }
      if synced { for edit in edits { ProbeLink.shared.sendFavouriteEdit(WatchFavourites.encode(edit)) } }
    }
    guard hubId != activeHubId || phoneKey != activeKey else { return }
    activeHubId = hubId
    activeKey = phoneKey
    objectWillChange.send()
  }

  /// A hub was unpaired: its list is deleted with it.
  func forget(hubId: String, phoneKey: String?) {
    book.forget(phoneKey: phoneKey, hubId: hubId)
    persist()
  }

  private func persist() {
    if let data = try? JSONEncoder().encode(book) { UserDefaults.standard.set(data, forKey: Self.storeKey) }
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
    guard let edit = book.toggle(deviceId, phoneKey: activeKey, editId: UUID().uuidString, now: Self.now) else {
      // No phone id for this hub yet: the tap is kept on its own list and sent once the id arrives.
      if synced, let hub = activeHubId, book.holdToggle(deviceId, hubId: hub, editId: UUID().uuidString, now: Self.now) { persist() }
      return
    }
    guard synced else { return }
    persist()
    ProbeLink.shared.sendFavouriteEdit(WatchFavourites.encode(edit))
    log.notice("favourite edit on \(edit.on, privacy: .public) pending \(self.state.pending.count, privacy: .public)")
  }

  func receive(_ snapshot: WatchFavouritesSnapshot) {
    book.receive(snapshot, now: Self.now)
    persist()
    log.notice("favourites received count \(snapshot.ids.count, privacy: .public) pending \(self.state.pending.count, privacy: .public)")
  }
}
