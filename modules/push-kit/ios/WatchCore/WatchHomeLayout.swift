import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the watch home's grid layout (planning#1342): the sections of the grid, the device-kind filter state,
/// the renamed-camera map the phone sends, and the pan maths of the full-screen live. No UI, no clock.

// MARK: Sections

/// One block of the home grid. Each is a pushed page; settings is the app's own section (diagnostics live there).
public enum WatchHomeSection: String, CaseIterable, Identifiable, Equatable {
  case favourites, cameras, rooms, devices, settings

  public var id: String { rawValue }

  /// The 2-column grid holds the first four; settings spans the full width under them.
  public static let gridSections: [WatchHomeSection] = [.favourites, .cameras, .rooms, .devices]

  /// The block's colour role; settings is neutral.
  public var role: PaletteRole? {
    switch self {
    case .favourites: return ControlCategory.Section.favourites.role
    case .cameras: return ControlCategory.Section.cameras.role
    case .rooms: return ControlCategory.Section.rooms.role
    case .devices: return ControlCategory.Section.devices.role
    case .settings: return nil
    }
  }

  public var symbol: String {
    switch self {
    case .favourites: return "star.fill"
    case .cameras: return "video.fill"
    case .rooms: return "square.split.bottomrightquarter.fill"
    case .devices: return "switch.2"
    case .settings: return "gearshape.fill"
    }
  }
}

// MARK: Devices filter

/// The kind selection of the devices page (held in a sheet). `selected` may name a kind that left the list.
public enum WatchDeviceFilter {
  /// The kind that really narrows the list: the selection if some tile still has it, else every kind (nil).
  public static func effective(selected: String?, present: [String]) -> String? {
    guard let selected, present.contains(selected) else { return nil }
    return selected
  }

  /// Picking the kind already selected clears it; any other kind replaces it.
  public static func picking(_ kind: String, selected: String?) -> String? { selected == kind ? nil : kind }

  /// The filter is worth offering only when there is more than one kind to choose between.
  public static func offered(present: [String]) -> Bool { present.count > 1 }
}

/// The devices page's whole selection (planning#1350): a type and a room, each optional, held by the filter sheet. A room
/// narrows to the devices the hub lists in it; nothing new is asked of the hub.
public struct WatchDeviceSelection: Equatable {
  public let kind: String?
  public let roomID: String?

  public init(kind: String? = nil, roomID: String? = nil) {
    self.kind = kind
    self.roomID = roomID
  }

  public static let none = WatchDeviceSelection()

  /// A filter is narrowing the list: the toolbar icon is filled.
  public var isActive: Bool { kind != nil || roomID != nil }

  /// Picking what is already selected clears it; anything else replaces it.
  public func pickingKind(_ picked: String) -> WatchDeviceSelection {
    WatchDeviceSelection(kind: kind == picked ? nil : picked, roomID: roomID)
  }

  public func pickingRoom(_ picked: String) -> WatchDeviceSelection {
    WatchDeviceSelection(kind: kind, roomID: roomID == picked ? nil : picked)
  }

  /// What still narrows: a type no tile has, or a room that left the hub's list, falls back to unconstrained.
  public func effective(presentKinds: [String], rooms: [WatchRoom]) -> WatchDeviceSelection {
    WatchDeviceSelection(
      kind: WatchDeviceFilter.effective(selected: kind, present: presentKinds),
      roomID: roomID.flatMap { id in rooms.contains { $0.id == id } ? id : nil })
  }

  /// The tiles the selection lets through, in their own order.
  public func apply(_ tiles: [WatchTile], rooms: [WatchRoom]) -> [WatchTile] {
    let inRoom = roomID.flatMap { id in rooms.first { $0.id == id }.map { Set($0.deviceIds) } }
    return tiles.filter { tile in
      if let kind, WatchDeviceKinds.normalised(tile.kind) != kind { return false }
      guard let inRoom else { return roomID == nil }
      guard case .device(let id) = tile.ref else { return false }
      return inRoom.contains(id)
    }
  }

  /// The sheet is worth offering when there is something to choose between.
  public static func offered(presentKinds: [String], rooms: [WatchRoom]) -> Bool {
    WatchDeviceFilter.offered(present: presentKinds) || !rooms.isEmpty
  }
}

// MARK: Renamed cameras

/// The camera names the phone keeps locally (`names` of the favourites message): only renamed cameras are in it.
public enum WatchCameraNames {
  /// Absent or not a map = no overrides. An entry with a non-numeric key, a negative id, a non-string or a blank name
  /// is ignored; the rest stay.
  public static func decode(_ body: [String: Any]) -> [Int: String] {
    guard let raw = body["names"] as? [String: Any] else { return [:] }
    var out: [Int: String] = [:]
    for (key, value) in raw {
      guard let id = Int(key), id >= 0, let name = (value as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
        !name.isEmpty
      else { continue }
      out[id] = name
    }
    return out
  }

  /// The name to draw for a tile: the phone's override for a device, else the hub's own.
  public static func display(_ tile: WatchTile, names: [Int: String]) -> String {
    guard case .device(let id) = tile.ref, tile.isCamera, let override = names[id] else { return tile.name }
    return override
  }

  /// The name of a device the caller only has an id and a fallback for (a live title).
  public static func display(deviceId: Int, fallback: String, names: [Int: String]) -> String { names[deviceId] ?? fallback }
}

// MARK: Camera order

/// The phone's camera arrangement (`viewer.cameras` order), applied to the hub's camera list with the SAME rule as the
/// phone's `applySavedOrder`: a camera named in the order takes its position, one it never heard of follows in the hub's
/// own order, an id that is gone leaves no hole. The result is always a permutation of the input.
public enum WatchCameraOrder {
  /// Absent or not a list = no arrangement. A non-integer or negative entry is ignored.
  public static func decode(_ body: [String: Any]) -> [Int] {
    guard let raw = body["order"] as? [Any] else { return [] }
    return raw.compactMap { ($0 as? NSNumber).flatMap { $0 === kCFBooleanTrue || $0 === kCFBooleanFalse ? nil : $0.intValue } }
      .filter { $0 >= 0 }
  }

  public static func apply(_ ids: [Int], order: [Int]) -> [Int] {
    guard !order.isEmpty else { return ids }
    var rank: [Int: Int] = [:]
    for (index, id) in order.enumerated() where rank[id] == nil { rank[id] = index }
    let named = ids.enumerated().compactMap { entry in rank[entry.element].map { (rank: $0, id: entry.element) } }
    let rest = ids.filter { rank[$0] == nil }
    return named.sorted { $0.rank < $1.rank }.map(\.id) + rest
  }
}

// MARK: Pan

/// The pan of a zoomed live picture, in points.
public struct WatchPan: Equatable {
  public var x: Double
  public var y: Double

  public static let zero = WatchPan(x: 0, y: 0)

  public init(x: Double, y: Double) {
    self.x = x
    self.y = y
  }

  /// A zoomed picture of `width` x `height` overflows its frame by `size * (zoom - 1)` in total, half on each side: the
  /// offset stays within that. At zoom 1 (or below) there is nothing to pan.
  public func clamped(zoom: Double, width: Double, height: Double) -> WatchPan {
    guard zoom > 1 else { return .zero }
    let maxX = width * (zoom - 1) / 2
    let maxY = height * (zoom - 1) / 2
    return WatchPan(x: min(max(x, -maxX), maxX), y: min(max(y, -maxY), maxY))
  }

  /// The pan after a drag of `translation` from the pan the drag began at, clamped to the zoomed picture.
  public static func dragged(
    from start: WatchPan, translation: (x: Double, y: Double), zoom: Double, width: Double, height: Double
  ) -> WatchPan {
    WatchPan(x: start.x + translation.x, y: start.y + translation.y).clamped(zoom: zoom, width: width, height: height)
  }
}
