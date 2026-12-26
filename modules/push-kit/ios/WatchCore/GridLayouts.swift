import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The user's saved grids (planning#1431), as the Devices grid widget draws them: `deviceTiles.listGridPresets` and
// `getGridPreset`, decoded and CHECKED here (the hub's answer is untrusted: an invalid cell is dropped and counted, never
// drawn), then placed on the widget's slots. A saved grid is complete: devices, places, spans, labels and the density, so the
// widget's own device list and density are ignored while one is picked.

public enum GridLayoutFamily: String, CaseIterable, Sendable {
  case medium, large

  public var size: LevelWidgetSize { self == .medium ? .medium : .large }
}

/// One placement of a saved grid: a slot (row-major over the grid's columns), how many columns it spans (1 or 2, horizontal),
/// the device and the placement's own label.
public struct GridLayoutCell: Equatable, Sendable {
  public let slot: Int
  public let span: Int
  public let deviceId: Int
  public let label: String?

  public init(slot: Int, span: Int, deviceId: Int, label: String? = nil) {
    self.slot = slot
    self.span = span
    self.deviceId = deviceId
    self.label = label
  }
}

public struct SavedGrid {
  public let id: String
  public let name: String
  /// Written over the rows of a Large grid; nil for none.
  public let title: String?
  public let family: GridLayoutFamily
  public let density: LevelWidgetDensity
  /// Valid cells only, in the order the hub sent them.
  public let cells: [GridLayoutCell]
  /// The record as the hub sent it: what the cache keeps.
  let raw: [String: Any]

  public init(
    id: String, name: String, title: String? = nil, family: GridLayoutFamily, density: LevelWidgetDensity, cells: [GridLayoutCell],
    raw: [String: Any] = [:]
  ) {
    self.title = title
    self.id = id
    self.name = name
    self.family = family
    self.density = density
    self.cells = cells
    self.raw = raw
  }

  /// The grid's own columns and rows.
  public var slots: (columns: Int, rows: Int) { LevelWidgetPlan.gridSlots(density: density, size: family.size) }
}

/// A saved grid with the number of cells the hub sent that were not usable.
public struct GridLayoutDecoded {
  public let layout: SavedGrid
  public let dropped: Int
}

/// What `getGridPreset` says: the grid, or that it is gone. A read that failed is not an answer (`decodeGet` is nil).
public enum GridLayoutGetAnswer {
  case found(GridLayoutDecoded)
  case deleted
}

public enum GridLayoutWire {
  public static let labelMax = 32
  /// As long as the hub lets a title be (`GRID_PRESET_NAME_MAX`).
  public static let titleMax = 64

  public static func listRequest(hub: URL, token: String, timeout: TimeInterval = 10) -> URLRequest? {
    WatchTilesWire.query(hub: hub, token: token, procedure: "listGridPresets", input: [:], timeout: timeout)
  }

  public static func getRequest(hub: URL, token: String, id: String, timeout: TimeInterval = 10) -> URLRequest? {
    guard !id.isEmpty else { return nil }
    return WatchTilesWire.query(hub: hub, token: token, procedure: "getGridPreset", input: ["id": id], timeout: timeout)
  }

  /// The usable grids of a list, in the hub's order; a record that is not usable is counted in `dropped`. nil: the answer is not a
  /// list (a refused status, another body).
  public static func decodeList(status: Int, data: Data) -> (layouts: [GridLayoutDecoded], unusable: Int)? {
    guard (200..<300).contains(status), let root = WatchTilesWire.payload(data), let entries = root["presets"] as? [Any] else { return nil }
    var layouts: [GridLayoutDecoded] = []
    var unusable = 0
    for entry in entries {
      if let decoded = decode(entry) { layouts.append(decoded) } else { unusable += 1 }
    }
    return (layouts, unusable)
  }

  /// `{preset: null}` is a grid that was deleted or is not the caller's; a record the build cannot use (an unknown family or
  /// density, no id) is NOT that: it is no answer, so the last good grid stays.
  public static func decodeGet(status: Int, data: Data) -> GridLayoutGetAnswer? {
    guard (200..<300).contains(status), let root = WatchTilesWire.payload(data), let preset = root["preset"] else { return nil }
    if preset is NSNull { return .deleted }
    return decode(preset).map(GridLayoutGetAnswer.found)
  }

  /// One record, checked. Cells that break a rule (a slot outside the grid, a span that is not 1 or 2, a wide cell that does not
  /// start on an even column or runs past the row, an overlap, a device placed twice) are dropped, first one wins.
  public static func decode(_ value: Any?) -> GridLayoutDecoded? {
    guard let entry = value as? [String: Any], let id = entry["id"] as? String, !id.isEmpty, let name = entry["name"] as? String,
      let family = (entry["family"] as? String).flatMap(GridLayoutFamily.init(rawValue:)),
      let density = (entry["density"] as? String).flatMap(LevelWidgetDensity.init(rawValue:)), let raw = entry["cells"] as? [Any]
    else { return nil }
    let shape = LevelWidgetPlan.gridSlots(density: density, size: family.size)
    var taken = Set<Int>()
    var devices = Set<Int>()
    var cells: [GridLayoutCell] = []
    for item in raw {
      guard let cell = cell(item, columns: shape.columns, rows: shape.rows), devices.insert(cell.deviceId).inserted else { continue }
      let covered = Set(cell.slot..<(cell.slot + cell.span))
      guard taken.isDisjoint(with: covered) else {
        devices.remove(cell.deviceId)
        continue
      }
      taken.formUnion(covered)
      cells.append(cell)
    }
    let layout = SavedGrid(
      id: id, name: name, title: words(entry["title"], max: titleMax), family: family, density: density, cells: cells, raw: entry)
    return GridLayoutDecoded(layout: layout, dropped: raw.count - cells.count)
  }

  private static func cell(_ item: Any, columns: Int, rows: Int) -> GridLayoutCell? {
    guard let entry = item as? [String: Any], let slot = WatchTilesWire.int(entry["slot"]), let span = WatchTilesWire.int(entry["span"]),
      let deviceId = WatchTilesWire.int(entry["deviceId"]), deviceId >= 0, (0..<(columns * rows)).contains(slot), span == 1 || span == 2
    else { return nil }
    if span == 2 {
      let column = slot % columns
      guard column % 2 == 0, column + 2 <= columns else { return nil }
    }
    return GridLayoutCell(slot: slot, span: span, deviceId: deviceId, label: words(entry["label"], max: labelMax))
  }

  /// A text a person typed, trimmed and bounded; nil when there is none.
  private static func words(_ value: Any?, max: Int) -> String? {
    let text = (value as? String).map { String($0.trimmingCharacters(in: .whitespacesAndNewlines).prefix(max)) }
    return text?.isEmpty == false ? text : nil
  }
}

/// One cell of a saved grid at its place.
public struct GridLayoutPlacement: Equatable, Sendable {
  public let cell: GridLayoutCell
  /// The level the cell is drawn at.
  public let level: LevelCell
  public let origin: LevelGridOrigin
}

public struct GridLayoutPlan: Equatable, Sendable {
  public let grid: LevelGrid
  /// The title drawn over the rows; nil when the grid has none, and on a Medium widget, whose cells need all of its height.
  public let title: String?
  public let placements: [GridLayoutPlacement]
}

public enum GridLayoutPlanner {
  /// Cell to level (planning#1431). Extended medium: span 1 is S, span 2 the full M. Extended large: span 1 a row, span 2 the M
  /// strip. Compact: span 1 the tap cell, span 2 a row.
  public static func level(density: LevelWidgetDensity, family: GridLayoutFamily, span: Int) -> LevelCell {
    switch (density, family, span) {
    case (.extended, .medium, 1): return .small
    case (.extended, .medium, _): return .mediumFull
    case (.extended, .large, 1): return .row
    case (.extended, .large, _): return .mediumStrip
    case (.compact, _, 1): return .tap
    case (.compact, _, _): return .row
    }
  }

  /// The grid at the widget's frame and each cell at its place, or nil when the grid is for the other widget size.
  public static func plan(_ layout: SavedGrid, size: LevelWidgetSize, frame: CGSize) -> GridLayoutPlan? {
    guard layout.family.size == size else { return nil }
    let shape = layout.slots
    let placements = layout.cells.map { cell in
      GridLayoutPlacement(
        cell: cell, level: level(density: layout.density, family: layout.family, span: cell.span),
        origin: LevelGridOrigin(column: cell.slot % shape.columns, row: cell.slot / shape.columns))
    }
    let title = layout.family == .large ? layout.title : nil
    let grid = LevelGrid(
      width: frame.width, height: frame.height, columns: shape.columns, rows: shape.rows, header: title == nil ? 0 : LevelGrid.titleHeader)
    return GridLayoutPlan(grid: grid, title: title, placements: placements)
  }
}

public enum GridLayoutDraw {
  /// The devices a saved grid names, in the order the grid keeps them, as ids (`DevicePick`) under the slot the widget reads.
  public static func picks(_ layout: SavedGrid, slot: String) -> [String] {
    layout.cells.map { DevicePick(slot: slot, deviceId: $0.deviceId).id }
  }

  /// Each placement drawn at its level, in its slot, under its own label (the device's name without one). A device with no live
  /// tile (the read dropped it) leaves its slot empty: the other cells keep their places. `dropped` counts them, for the log.
  public static func cells(
    _ plan: GridLayoutPlan, devices: [LevelDevice], locale: Locale = .current, languages: [String] = Locale.preferredLanguages
  ) -> (cells: [LevelGridCell], dropped: Int) {
    var byId: [Int: LevelDevice] = [:]
    for device in devices { if case .device(let id) = device.tile.ref { byId[id] = device } }
    var dropped = 0
    let cells = plan.placements.compactMap { placement -> LevelGridCell? in
      guard let device = byId[placement.cell.deviceId] else {
        dropped += 1
        return nil
      }
      let span = placement.cell.span
      let draw = LevelInterpreter.draw(
        device.labelled(placement.cell.label), cell: placement.level, width: plan.grid.cellWidth(span: span),
        height: plan.grid.cellHeight(placement.level), rowStyle: .wide, locale: locale, languages: languages)
      return LevelGridCell(cell: placement.level, span: span, draw: draw, origin: placement.origin)
    }
    return (cells, dropped)
  }
}
