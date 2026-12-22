import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the watch's home (planning#1242 S2): the four vertical pages (favourites, cameras, rooms, devices),
/// what each is made of, and the favourites the phone and the watch both edit. No network, no UI, no clock (the caller
/// passes `now`).

// MARK: Favourites

/// One change the watch made to the favourites, on its way to the phone.
public struct WatchFavouriteEdit: Equatable, Codable {
  public let id: String
  public let deviceId: Int
  public let on: Bool
  /// Seconds since 1970; an edit the phone never acknowledged is dropped after `WatchFavourites.maxPendingAge`.
  public let at: Double
  /// The hub the list this edit was made on belongs to (an opaque id the phone named; empty before any list arrived).
  /// The phone applies the edit only to that hub's list.
  public let hub: String

  public init(id: String, deviceId: Int, on: Bool, at: Double, hub: String = "") {
    self.id = id
    self.deviceId = deviceId
    self.on = on
    self.at = at
    self.hub = hub
  }
}

/// What the phone sends: its list, the hub it belongs to, and the ids of the watch edits it handled (applied or skipped).
public struct WatchFavouritesSnapshot: Equatable {
  public let ids: [Int]
  public let applied: [String]
  public let hub: String
  /// The cameras the phone renamed, by device id; empty = no overrides.
  public let names: [Int: String]
  /// The phone's saved camera arrangement (`viewer.cameras` order); empty = the hub's own order.
  public let order: [Int]

  public init(ids: [Int], applied: [String], hub: String = "", names: [Int: String] = [:], order: [Int] = []) {
    self.ids = ids
    self.applied = applied
    self.hub = hub
    self.names = names
    self.order = order
  }
}

/// The favourites as the watch holds them: the last list the phone sent, and the edits the phone has not acknowledged,
/// shown on top of it so a tap reads at once.
public struct WatchFavouritesState: Equatable, Codable {
  /// The last list received, in the phone's order.
  public private(set) var ids: [Int]
  /// False until a list arrived: the favourites page then has nothing to say about the phone.
  public private(set) var received: Bool
  public private(set) var pending: [WatchFavouriteEdit]
  /// The hub the held list belongs to.
  public private(set) var hub: String
  /// The phone's camera-name overrides, kept next to the list.
  public private(set) var names: [Int: String]
  /// The phone's saved camera order, kept next to the list.
  public private(set) var order: [Int]

  public init(
    ids: [Int] = [], received: Bool = false, pending: [WatchFavouriteEdit] = [], hub: String = "",
    names: [Int: String] = [:], order: [Int] = []
  ) {
    self.ids = ids
    self.received = received
    self.pending = pending
    self.hub = hub
    self.names = names
    self.order = order
  }

  /// A state stored before the names existed decodes with no overrides.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    ids = try c.decode([Int].self, forKey: .ids)
    received = try c.decode(Bool.self, forKey: .received)
    pending = try c.decode([WatchFavouriteEdit].self, forKey: .pending)
    hub = try c.decode(String.self, forKey: .hub)
    names = try c.decodeIfPresent([Int: String].self, forKey: .names) ?? [:]
    order = try c.decodeIfPresent([Int].self, forKey: .order) ?? []
  }

  /// The phone's list replaces the held one; the edits it names as handled are acknowledged and leave. An edit made
  /// for another hub than the list's is dropped too: the phone would skip it, and it must not show on this list.
  public mutating func receive(_ snapshot: WatchFavouritesSnapshot, now: Double) {
    ids = snapshot.ids
    received = true
    hub = snapshot.hub
    names = snapshot.names
    order = snapshot.order
    let applied = Set(snapshot.applied)
    pending = pending.filter { !applied.contains($0.id) && $0.hub == snapshot.hub }
    expire(now: now)
  }

  /// The list the watch shows: the phone's, each unacknowledged edit applied in the order it was made. An id the
  /// device list no longer has stays here and is dropped where the tiles are matched (`WatchHomeRows.favourites`).
  public func merged(now: Double) -> [Int] {
    var list = ids
    for edit in pending where now - edit.at <= WatchFavourites.maxPendingAge {
      if edit.on {
        if !list.contains(edit.deviceId) { list.append(edit.deviceId) }
      } else {
        list.removeAll { $0 == edit.deviceId }
      }
    }
    return list
  }

  public func isFavourite(_ deviceId: Int, now: Double) -> Bool { merged(now: now).contains(deviceId) }

  /// The tap on a star: the opposite of what the row shows now. A newer edit of the same device replaces the older one
  /// that is still waiting, so the queue holds one per device.
  @discardableResult
  public mutating func toggle(_ deviceId: Int, editId: String, now: Double) -> WatchFavouriteEdit {
    let edit = WatchFavouriteEdit(id: editId, deviceId: deviceId, on: !isFavourite(deviceId, now: now), at: now, hub: hub)
    pending.removeAll { $0.deviceId == deviceId }
    pending.append(edit)
    expire(now: now)
    return edit
  }

  /// Edits made while the list's hub had no phone id, now addressed to it: they wait for the phone's acknowledgement.
  public mutating func adopt(_ edits: [WatchFavouriteEdit]) {
    for edit in edits {
      pending.removeAll { $0.deviceId == edit.deviceId }
      pending.append(edit)
    }
  }

  private mutating func expire(now: Double) {
    pending = pending.filter { now - $0.at <= WatchFavourites.maxPendingAge }
  }
}

public struct WatchFavouritesBook: Equatable, Codable {
  /// The phone's lists, by the id the phone knows each hub by. A list received from the phone is only ever filed under
  /// the hub it names, and is never what another hub falls back to.
  public private(set) var lists: [String: WatchFavouritesState]
  /// The one list a watch kept before it could hold several hubs, carried over once. It belongs to the record it was
  /// bound to (`legacyHubId`), is read-only, and `receive` never writes it.
  public private(set) var legacy: WatchFavouritesState?
  public private(set) var legacyHubId: String?

  public init(lists: [String: WatchFavouritesState] = [:], legacy: WatchFavouritesState? = nil, legacyHubId: String? = nil) {
    self.lists = lists
    self.legacy = legacy
    self.legacyHubId = legacyHubId
  }

  /// The list of one paired hub: the phone's list under its phone id; a record with no phone id yet shows only the
  /// carried-over list bound to that very record, else nothing.
  public func state(phoneKey: String?, hubId: String) -> WatchFavouritesState? {
    if let phoneKey { return lists[phoneKey] }
    return legacyHubId == hubId ? legacy : nil
  }

  /// The carried-over list belongs to the migrated record: bound once, to the first record seen without a phone id
  /// while it is the only hub; dropped when that record has its phone id (the phone's list replaces it).
  /// Returns the edits made on the carried-over list while its record had no phone id, now addressed to that hub: the
  /// caller sends them. They are kept only on the list bound to this record, so they can reach no other hub.
  @discardableResult
  public mutating func follow(hubId: String, phoneKey: String?, sole: Bool) -> [WatchFavouriteEdit] {
    guard let held = legacy else { return [] }
    if let phoneKey {
      guard legacyHubId == nil || legacyHubId == hubId else { return [] }
      let edits =
        legacyHubId == hubId
        ? held.pending.map { WatchFavouriteEdit(id: $0.id, deviceId: $0.deviceId, on: $0.on, at: $0.at, hub: phoneKey) } : []
      dropLegacy()
      if !edits.isEmpty {
        var list = lists[phoneKey] ?? WatchFavouritesState(hub: phoneKey)
        list.adopt(edits)
        lists[phoneKey] = list
      }
      return edits
    } else if legacyHubId == nil, sole {
      legacyHubId = hubId
    }
    return []
  }

  /// A star tapped on a record with no phone id: kept on the list bound to that record, sent when its id arrives.
  /// False when there is no such list (nothing is kept, so nothing can be sent to the wrong hub).
  public mutating func holdToggle(_ deviceId: Int, hubId: String, editId: String, now: Double) -> Bool {
    guard legacyHubId == hubId, var held = legacy else { return false }
    held.toggle(deviceId, editId: editId, now: now)
    legacy = held
    return true
  }

  public mutating func dropLegacy() {
    legacy = nil
    legacyHubId = nil
  }

  /// A hub was unpaired: its list goes with it.
  public mutating func forget(phoneKey: String?, hubId: String) {
    if let phoneKey { lists[phoneKey] = nil }
    if legacyHubId == hubId { dropLegacy() }
  }

  public mutating func receive(_ snapshot: WatchFavouritesSnapshot, now: Double) {
    var list = lists[snapshot.hub] ?? WatchFavouritesState(hub: snapshot.hub)
    list.receive(snapshot, now: now)
    lists[snapshot.hub] = list
  }

  /// The edit of a star. Nil without a phone id: an edit that cannot be addressed to its hub is never sent.
  public mutating func toggle(_ deviceId: Int, phoneKey: String?, editId: String, now: Double) -> WatchFavouriteEdit? {
    guard let phoneKey else { return nil }
    var list = lists[phoneKey] ?? WatchFavouritesState(hub: phoneKey)
    let edit = list.toggle(deviceId, editId: editId, now: now)
    lists[phoneKey] = list
    return edit
  }
}

/// The two messages that cross WatchConnectivity for the favourites.
public enum WatchFavourites {
  public static let listKind = "watch-favourites"
  public static let editKind = "watch-fav-edit"
  /// An edit the phone never acknowledged (never opened, or the watch app outlived the queue) stops showing after this.
  public static let maxPendingAge: Double = 7 * 24 * 3600

  /// The phone's list; nil for any other message. An id that is not a device id is dropped.
  public static func decode(_ body: [String: Any]) -> WatchFavouritesSnapshot? {
    guard body["kind"] as? String == listKind, let raw = body["ids"] as? [Any] else { return nil }
    let ids = raw.compactMap { ($0 as? NSNumber).flatMap { $0 === kCFBooleanTrue || $0 === kCFBooleanFalse ? nil : $0.intValue } }
    return WatchFavouritesSnapshot(
      ids: ids.filter { $0 >= 0 }, applied: (body["applied"] as? [Any] ?? []).compactMap { $0 as? String },
      hub: body["hub"] as? String ?? "", names: WatchCameraNames.decode(body),
      order: WatchCameraOrder.decode(body))
  }

  /// What the watch queues for the phone.
  public static func encode(_ edit: WatchFavouriteEdit) -> [String: Any] {
    ["kind": editKind, "editId": edit.id, "deviceId": edit.deviceId, "on": edit.on, "hub": edit.hub]
  }
}

// MARK: Tiles of the pages

/// The tiles the hub answered, by device id. A device the hub answered `null` for is KNOWN and absent; one not asked
/// yet is unknown, and a page never draws unknown as absent.
public struct WatchTilePool: Equatable {
  public private(set) var tiles: [Int: WatchTile] = [:]
  public private(set) var known: Set<Int> = []
  private var revisions: [[Int]: String] = [:]

  public init() {}

  /// The revision of the last answer to exactly these ids, to send as `ifChangedSince`.
  public func revision(for ids: [Int]) -> String? { revisions[ids] }

  public func isKnown(_ id: Int) -> Bool { known.contains(id) }

  public func tile(_ id: Int) -> WatchTile? { tiles[id] }

  /// Folds one batch's answer in. `unchanged` keeps what the pool holds for those ids; a failure changes nothing.
  public mutating func apply(ids: [Int], answer: WatchBatchAnswer) {
    guard case .tiles(let list, let revision) = answer, list.count == ids.count else { return }
    for (id, tile) in zip(ids, list) {
      known.insert(id)
      tiles[id] = tile
    }
    revisions[ids] = revision
  }

  /// The tile a `run` handed back, in the place of the one it replaced.
  public mutating func replace(_ tile: WatchTile) {
    guard case .device(let id) = tile.ref, known.contains(id) else { return }
    tiles[id] = tile
  }
}

// MARK: Rows of the pages

public enum WatchHomeRows {
  /// The favourites page: each favourite whose tile the hub gave, in the favourites' order. A device the hub answered
  /// nothing for (gone, or not visible any more) is not drawn.
  public static func favourites(ids: [Int], pool: WatchTilePool) -> [WatchTile] {
    ids.compactMap { pool.tile($0) }
  }

  /// A list of ids as the tiles the hub gave, in the list's order.
  public static func tiles(ids: [Int], pool: WatchTilePool) -> [WatchTile] {
    ids.compactMap { pool.tile($0) }
  }

  /// Every id of the list has been answered (a tile or nothing).
  public static func answered(ids: [Int], pool: WatchTilePool) -> Bool { ids.allSatisfy(pool.isKnown) }

  /// The ids of `wanted` the pool has no answer for: what a changed favourites list still has to ask the hub.
  public static func missing(wanted: [Int], pool: WatchTilePool) -> [Int] { wanted.filter { !pool.isKnown($0) } }

  /// Every id a refresh asks the hub for: the favourites first (the first page), then cameras, devices, the rooms'
  /// own devices and the children of the containers (their pages); a repeat is asked once.
  public static func wanted(favourites: [Int], sections: WatchSections) -> [Int] {
    var seen = Set<Int>()
    let children = sections.containers.flatMap { [WatchContainers.topId($0)] + $0.childIds }
    let all = favourites + sections.cameras + sections.devices + sections.rooms.flatMap(\.deviceIds) + children
    return all.filter { seen.insert($0).inserted }
  }
}

/// The kind picker of the devices page, and its groups.
public struct WatchKindGroup: Equatable, Identifiable {
  public let kind: String
  public let tiles: [WatchTile]
  public var id: String { kind }
}

public enum WatchDeviceKinds {
  /// The hub's tile kinds, in the order the page lists them; a kind this build does not know reads as `generic`.
  public static let order = [
    "light", "switch", "fan", "heater", "siren", "lock", "cover", "valve", "climate", "alarm", "action", "vacuum",
    "mower", "media", "sensor-binary", "sensor-measurement", "camera", "generic",
  ]

  public static func normalised(_ kind: String) -> String { order.contains(kind) ? kind : "generic" }

  /// The tiles by kind, in the fixed order, each group in the tiles' own order; a kind with no tile is not a group.
  public static func groups(_ tiles: [WatchTile]) -> [WatchKindGroup] {
    order.compactMap { kind in
      let members = tiles.filter { normalised($0.kind) == kind }
      return members.isEmpty ? nil : WatchKindGroup(kind: kind, tiles: members)
    }
  }

  /// The groups the picker narrows to: `nil` is every kind. A kind no tile has leaves nothing.
  public static func filtered(_ tiles: [WatchTile], kind: String?) -> [WatchKindGroup] {
    let all = groups(tiles)
    guard let kind else { return all }
    return all.filter { $0.kind == kind }
  }
}

// MARK: Page state

/// How far the refresh got.
public enum WatchHomeLoad: Equatable {
  case loading
  case loaded
  case unauthorized
  case notPaired
  /// The hub did not give a usable answer; the failure is kept when the transport reported one.
  case unreachable(WatchNetFailure? = nil)
}

/// When the home asks the hub again without the person doing anything. Pairing arrives while the home is already on
/// screen (the phone pairs the watch by itself), so appearing is not the only moment.
public enum WatchHomeRefresh {
  public enum Trigger: Equatable {
    /// The pairing record appeared or was removed.
    case pairingChanged
    /// The watch app came to the foreground.
    case sceneActive
  }

  /// A pairing change always refreshes. The foreground retries only a state that can recover by itself (not paired yet,
  /// hub unreachable, credential refused); a loaded or loading home is left alone, so a wrist raise does not refetch.
  public static func shouldRefresh(on trigger: Trigger, load: WatchHomeLoad) -> Bool {
    switch trigger {
    case .pairingChanged: return true
    case .sceneActive:
      switch load {
      case .notPaired, .unreachable, .unauthorized: return true
      case .loading, .loaded: return false
      }
    }
  }

  /// The refresh button of a list page: a press while a read is already going does nothing (the button is disabled and
  /// shows a spinner), any other state reads again.
  public static func manualRefreshAllowed(inFlight: Bool) -> Bool { !inFlight }
}

/// What a page draws instead of, or with, its rows.
public enum WatchPageState: Equatable {
  case loading
  case rows
  case empty
  case unauthorized
  case notPaired
  case unreachable(WatchNetFailure? = nil)
}

public enum WatchHomePage {
  /// `answered` is whether the page's ids were all answered; `rowCount` the rows it can draw. Not-yet-known is
  /// `loading`, never `empty`; a failure never wipes rows that were already drawn.
  public static func state(load: WatchHomeLoad, answered: Bool, rowCount: Int) -> WatchPageState {
    switch load {
    case .notPaired: return .notPaired
    case .unauthorized: return .unauthorized
    case .loading: return rowCount > 0 ? .rows : (answered ? .empty : .loading)
    case .unreachable(let failure): return rowCount > 0 ? .rows : (answered ? .empty : .unreachable(failure))
    // Loaded but the page's own ids are still unanswered (a favourite just added, its tile on the way): not empty yet.
    case .loaded: return rowCount > 0 ? .rows : (answered ? .empty : .loading)
    }
  }
}

// MARK: Text

public enum WatchHomeText {
  /// The title of the root view, beside the clock.
  public static let appName = "Dominevo"

  public enum Label: Equatable {
    case favourites, cameras, rooms, devices, settings, loading, kindFilter, refresh
    case emptyFavourites, emptyCameras, emptyRooms, emptyDevices, emptyRoom, containerChildren
    case unauthorized, favourite, unfavourite, resetFilter, roomFilter, filtersDone, filters, diagnostics, version, hubs
    case kind(String)
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    func t(_ key: String) -> String { NativeText.text(key, [:], preferredLanguages: preferredLanguages) }
    switch label {
    case .favourites: return t("watch.home.favourites")
    case .cameras: return t("watch.home.cameras")
    case .rooms: return t("watch.home.rooms")
    case .devices: return t("watch.home.devices")
    case .settings: return t("watch.home.settings")
    case .loading: return t("watch.common.loading")
    case .kindFilter: return t("watch.home.kindFilter")
    case .refresh: return t("watch.home.refresh")
    case .emptyFavourites: return t("watch.home.emptyFavourites")
    case .emptyCameras: return t("watch.home.emptyCameras")
    case .emptyRooms: return t("watch.home.emptyRooms")
    case .emptyDevices: return t("watch.home.emptyDevices")
    case .emptyRoom: return t("watch.home.emptyRoom")
    case .containerChildren: return t("watch.home.containerChildren")
    case .unauthorized: return t("watch.home.unauthorized")
    case .favourite: return t("watch.home.favourite")
    case .unfavourite: return t("watch.home.unfavourite")
    case .resetFilter: return t("watch.home.resetFilter")
    case .roomFilter: return t("watch.home.roomFilter")
    case .filtersDone: return t("watch.home.filtersDone")
    case .filters: return t("watch.home.filters")
    case .diagnostics: return t("watch.home.diagnostics")
    case .version: return t("watch.home.version")
    case .hubs: return t("watch.home.hubs")
    case .kind(let kind): return t("watch.home.kind.\(WatchDeviceKinds.normalised(kind))")
    }
  }
}

// MARK: Version

/// The installed build as the settings page shows it, "0.1.172 (74)": the marketing version and the build number, so a
/// report from the wrist names exactly which build it came from.
public enum WatchAppVersion {
  public static func display(info: [String: Any]?) -> String {
    let short = info?["CFBundleShortVersionString"] as? String ?? ""
    let build = info?["CFBundleVersion"] as? String ?? ""
    switch (short.isEmpty, build.isEmpty) {
    case (false, false): return "\(short) (\(build))"
    case (false, true): return short
    case (true, false): return "(\(build))"
    case (true, true): return "—"
    }
  }
}
