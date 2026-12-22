import Foundation

// What the sources of a design answered (planning#1399): the input of `WidgetInterpreter`. Everything a tree binds to is
// one of these, so a source of any kind (a device, a calendar, a list of tiles) reaches the layout the same way.

/// One resolved datum. A leaf of the tree draws it; a list repeats over `items`.
public indirect enum WidgetField: Equatable, Sendable {
  case text(String)
  case number(Double)
  case flag(Bool)
  /// A palette ink word (`WidgetInk`): the tone of a tile, a state colour.
  case ink(WidgetInk)
  /// A colour the item carries (a calendar's colour): drawn only through the `data` ink.
  case color(String)
  case series([Double])
  /// A running timer, drawn live by the system: counts down to the date, or up from it.
  case countdown(Date)
  case elapsed(Date)
  case items([WidgetItem])
  /// What a `device.run` button runs: data only, never from the design document.
  case command(WidgetCommand)
  /// The control strip of a device row (`controls` leaf).
  case controls([WidgetControl])
}

public typealias WidgetItem = [String: WidgetField]

public struct WidgetData: Equatable, Sendable {
  /// One answer per value source (device, node metric, pipeline), by source key.
  public var values: [String: WidgetValue]
  /// A camera source's picture, by source key.
  public var pictures: [String: Data]
  /// The fields of a source that is one record (a calendar's header: title, banner), by source key.
  public var records: [String: WidgetItem]
  /// The collections of a source, by `<key>.<name>` (a calendar's `days`, a tiles source's `items`).
  public var collections: [String: [WidgetItem]]
  /// The calendar painting its marks in the design's accent instead of each calendar's colour.
  public var mono: Bool
  /// The calendar's accent when it is not the primary one: the ink put on the today circle is that role's `on` ink.
  public var accent: PaletteRole?
  /// The role whose fill tints the widget: every foreground ink becomes that role's `on` ink. nil is the system background.
  public var backdrop: PaletteRole?

  public init(
    values: [String: WidgetValue] = [:], pictures: [String: Data] = [:], records: [String: WidgetItem] = [:],
    collections: [String: [WidgetItem]] = [:], mono: Bool = false, accent: PaletteRole? = nil, backdrop: PaletteRole? = nil
  ) {
    self.accent = accent
    self.backdrop = backdrop
    self.values = values
    self.pictures = pictures
    self.records = records
    self.collections = collections
    self.mono = mono
  }

  /// The value sources of a design, read through the seam. A source that answers fewer items than asked leaves the rest
  /// missing with a read failure; a design with no value source asks nothing.
  public static func read(_ design: WidgetDesign, values source: WidgetValueSource) async -> WidgetData {
    await read([design], values: source)[0]
  }

  /// The value sources of several designs asked in ONE read, answered per design in the order given. Source keys only mean
  /// something inside their own design, so the answers are matched by position, never by key; a design with no value source
  /// asks nothing, and when none asks anything the seam is not called.
  public static func read(_ designs: [WidgetDesign], values source: WidgetValueSource) async -> [WidgetData] {
    let asked = designs.map { $0.sources.filter { $0.kind.readsValue } }
    let all = asked.flatMap { $0 }
    let answers = all.isEmpty ? [] : await source.values(for: all)
    var offset = 0
    return asked.map { sources in
      var values: [String: WidgetValue] = [:]
      for (index, item) in sources.enumerated() {
        values[item.key] = offset + index < answers.count ? answers[offset + index] : .missing(.readFailed)
      }
      offset += sources.count
      return WidgetData(values: values)
    }
  }

  /// The same data with every command of its values stamped with the hub they were read from.
  public func stamped(slot: String?) -> WidgetData {
    var next = self
    next.values = values.mapValues { $0.stamped(slot: slot) }
    return next
  }

  /// The data plus the picture of every camera source (cache only: a widget refresh never wakes a camera).
  public static func read(
    _ design: WidgetDesign, values source: WidgetValueSource, snapshots: WidgetSnapshotSource, width: Int
  ) async -> WidgetData {
    var data = await read(design, values: source)
    for camera in design.sources where camera.kind == .camera && camera.deviceId > 0 {
      if let picture = await snapshots.snapshot(deviceId: camera.deviceId, width: width) {
        data.pictures[camera.key] = picture
      }
    }
    return data
  }
}
