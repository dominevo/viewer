import Foundation

// A composite device in the Devices widget (planning#1418). When the widget shows ONE device that offers several values (a
// weather station: temperature, humidity, wind, rain, light), it lays out that device's values by itself, in the hub's
// order: as many as fit. The app writes, per device, the values the hub offers for it (the list its device-value picker
// draws); the widget reads them through the same `deviceTiles.readValues` call the design engine's `value` node uses, so
// nothing new is asked of the hub. There is no choice for the operator to make.

/// One value a device offers: what the hub reads it by (`cap` + `path`) and how it is named and unitised.
public struct DeviceValueOption: Codable, Equatable, Hashable, Sendable, Identifiable {
  /// `<cap>|<path>`, written by the app (`deviceValueId`).
  public let id: String
  public let cap: String
  public let path: String
  public let label: String
  /// The unit the hub names for it, when it names one; the value's own display unit wins when the read has one.
  public let unit: String?
  /// The measured quantity the hub declares for the field (temperature, humidity, power...); nil for a field that measures
  /// nothing (a state, a switch, a brightness). Absent from a catalogue written before it was kept.
  public let quantity: String?

  public init(id: String, cap: String, path: String, label: String, unit: String? = nil, quantity: String? = nil) {
    self.quantity = quantity
    self.id = id
    self.cap = cap
    self.path = path
    self.label = label
    self.unit = unit
  }

  /// The source the design engine reads this value through.
  public func source(deviceId: Int) -> WidgetSource {
    WidgetSource(key: "v\(deviceId)", kind: .device, deviceId: deviceId, cap: cap, path: path, label: label)
  }
}

/// The values of every device, stamped with the credential slot of the hub they were written for. A list is offered only
/// under that same slot: a device id means nothing on another hub.
public struct DeviceValueCatalogFile: Codable, Equatable, Sendable {
  public var slot: String?
  public var devices: [String: [DeviceValueOption]]

  public init(slot: String? = nil, devices: [String: [DeviceValueOption]] = [:]) {
    self.slot = slot
    self.devices = devices
  }

  /// The values of one device of the hub `slot`; nil when this file does not know the device under that hub (no file, an
  /// unstamped one, another hub's, or a device the app wrote nothing for).
  public func options(slot: String?, deviceId: Int) -> [DeviceValueOption]? {
    guard let slot, self.slot == slot else { return nil }
    return devices[String(deviceId)]
  }

  /// nil for a body that is not a catalogue.
  public static func decode(_ data: Data?) -> DeviceValueCatalogFile? {
    guard let data else { return nil }
    return try? JSONDecoder().decode(DeviceValueCatalogFile.self, from: data)
  }
}

/// The catalogue in the App Group container: the app writes it, the widget extension reads it.
public struct DeviceValueCatalogStore: Sendable {
  public static let fileName = "device-values.json"
  private let url: URL

  public init(directory: URL) { url = directory.appendingPathComponent(Self.fileName) }

  public static func appGroup(bundle: Bundle = .main) -> DeviceValueCatalogStore? {
    guard let group = bundle.object(forInfoDictionaryKey: PushKitConfig.Key.appGroup) as? String, !group.isEmpty,
      let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    else { return nil }
    return DeviceValueCatalogStore(directory: directory)
  }

  /// An absent or unreadable file is an empty catalogue: every device then keeps its tile.
  public func load() -> DeviceValueCatalogFile {
    DeviceValueCatalogFile.decode(try? Data(contentsOf: url)) ?? DeviceValueCatalogFile()
  }

  /// Writes the catalogue only when it differs from the one held; `changed` is false when nothing was written (and the
  /// caller has nothing to reload). `saved` is false when the write failed.
  public func saveIfChanged(_ file: DeviceValueCatalogFile) -> (saved: Bool, changed: Bool) {
    if load() == file, FileManager.default.fileExists(atPath: url.path) { return (true, false) }
    return (save(file), true)
  }

  @discardableResult
  public func save(_ file: DeviceValueCatalogFile) -> Bool {
    guard let data = try? JSONEncoder().encode(file) else { return false }
    return (try? data.write(to: url, options: .atomic)) != nil
  }
}

/// One drawn row of a composite device: the value's label and its reading (number and unit, or a state word).
public struct DeviceValueRow: Equatable, Sendable {
  public let label: String
  public let reading: String
}

public enum DeviceValueRows {
  /// How many values each kind draws for a device. The Device widget lays them out as rows: roughly 3 on small, 6 on medium.
  /// A list row and a grid cell carry them as one line that truncates to the width, so four is what that line can use.
  public static func capacity(kind: DevicesWidgetKind, size: WidgetSizeClass) -> Int {
    guard kind == .single else { return 4 }
    switch size {
    case .small: return 3
    case .medium: return 6
    default: return candidateMax
    }
  }

  /// The Device widget's rows for a size.
  public static func capacity(_ size: WidgetSizeClass) -> Int { capacity(kind: .single, size: size) }

  /// The separator of the inline line a list row and a grid cell draw.
  public static let lineSeparator = " · "

  /// The most values asked of the hub for one device: more than the largest capacity, so a value that cannot be read
  /// (offline sensor, no value yet) does not leave a gap while later ones can fill it.
  public static let candidateMax = 12

  /// The measurements a device offers, when it is composite: at least two DIFFERENT measured quantities. A switch state, a
  /// brightness and a mode measure nothing; a setpoint measures what the device's own reading measures, so it adds no
  /// second quantity; a plug's power is one. All of those are what the tile already shows as its state or its controls, so
  /// the tile stays. nil keeps today's tile. A device the catalogue does not know is logged once per device with its id (the
  /// catalogue is written by the app, so a missing one is a gap to see, not a state to draw around).
  public static func composite(
    deviceId: Int, slot: String?, catalog: DeviceValueCatalogFile, log: PushKitLog?, everyValue: Bool = false
  ) -> [DeviceValueOption]? {
    guard let options = catalog.options(slot: slot, deviceId: deviceId) else {
      if WidgetLogOnce.first("device-values-missing|\(deviceId)") {
        log?.info(
          "device values catalogue has no entry, showing the tile",
          ["deviceId": deviceId, "reason": catalog.slot == nil ? "no-catalog" : catalog.slot == slot ? "no-device" : "other-hub"])
      }
      return nil
    }
    if everyValue { return options.isEmpty ? nil : options }
    let measured = options.filter { $0.quantity != nil }
    return Set(measured.compactMap(\.quantity)).count >= 2 ? measured : nil
  }

  /// The rows to draw, in the hub's order: the first `limit` values that were read. A value the hub has no reading for is
  /// skipped (never drawn as a zero); when none at all came the caller keeps the tile, and it is logged with the device id.
  public static func rows(
    deviceId: Int, options: [DeviceValueOption], limit: Int, source: WidgetValueSource, log: PushKitLog?,
    languages: [String] = Locale.preferredLanguages, locale: Locale = .current
  ) async -> [DeviceValueRow] {
    let asked = Array(options.prefix(min(candidateMax, limit * 2)))
    let answers = await source.values(for: asked.map { $0.source(deviceId: deviceId) })
    var out: [DeviceValueRow] = []
    for (index, option) in asked.enumerated() where index < answers.count && answers[index].value != nil {
      out.append(DeviceValueRow(label: option.label, reading: reading(option: option, value: answers[index], languages: languages, locale: locale)))
      if out.count == limit { break }
    }
    if out.isEmpty { log?.warning("device values not read, showing the tile", ["deviceId": deviceId, "asked": asked.count]) }
    return out
  }

  /// The rows of every composite device the widget draws, by device id: the devices the kind and size show, each read with
  /// the values the catalogue lists for it, in the catalogue's order. A device with one value, none in the catalogue, or
  /// none readable is absent and keeps its tile.
  public static func collect(
    deviceIds: [Int], kind: DevicesWidgetKind, size: WidgetSizeClass, options: WidgetDevicesOptions, slot: String?,
    catalog: DeviceValueCatalogFile, source: WidgetValueSource, log: PushKitLog?
  ) async -> [Int: [DeviceValueRow]] {
    let drawn = deviceIds.prefix(WidgetDevicesPresets.shown(kind, size, options))
    var found: [Int: [DeviceValueRow]] = [:]
    for deviceId in drawn {
      // The large Device has the room for every reading the tile carries, composite or not (a fan's speed and mode).
      let everyValue = kind == .single && size == .large
      guard let offered = composite(deviceId: deviceId, slot: slot, catalog: catalog, log: log, everyValue: everyValue) else { continue }
      let read = await rows(
        deviceId: deviceId, options: offered, limit: capacity(kind: kind, size: size), source: source, log: log)
      if !read.isEmpty { found[deviceId] = read }
    }
    return found
  }

  /// The reading as the design engine's `value` node draws it; the catalogue's unit is used only when the read names none.
  static func reading(option: DeviceValueOption, value: WidgetValue, languages: [String], locale: Locale) -> String {
    switch value.value {
    case .text(let state)?: return WidgetText.state(state, preferredLanguages: languages)
    case .flag(let on)?: return WidgetText.state(on ? "on" : "off", preferredLanguages: languages)
    case .number?, nil:
      let format = WidgetFormat(unit: value.display?.unit == nil ? option.unit : nil)
      return WidgetFormatter.measurement(value, format: format, locale: locale)
    }
  }

  /// The tile's item with the rows added: `values` (label and reading rows, the Device widget), `valueLine` (the readings
  /// the cell does not already show, joined: the grid cell's second line; a reading is left out only when it IS the tile's
  /// state text or value, never by its position) and `line` (all
  /// the readings joined, the list row's text after the name). The icon, tone, name,
  /// state and commands stay the tile's own.
  public static func apply(_ rows: [DeviceValueRow], to item: WidgetItem) -> WidgetItem {
    var next = item
    let line = rows.map(\.reading).joined(separator: lineSeparator)
    next["values"] = .items(rows.map { ["label": .text($0.label), "reading": .text($0.reading)] })
    let shown = ["stateText", "value"].compactMap { key -> String? in
      if case .text(let text)? = item[key] { return text }
      return nil
    }
    next["valueLine"] = .text(rows.map(\.reading).filter { !shown.contains($0) }.joined(separator: lineSeparator))
    next["line"] = .text(line)
    return next
  }

  /// A device with no values beside composite ones in the same widget: its list line is its state, as today, and its
  /// grid cell has no second line.
  public static func plain(_ item: WidgetItem) -> WidgetItem {
    var next = item
    next["valueLine"] = .text("")
    next["line"] = item["stateText"] ?? .text("")
    return next
  }
}
