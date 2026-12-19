import Foundation

// The widget design (planning#1353): what the operator composes in Settings -> Widgets and the hub keeps in the account
// settings (`viewer.widgets`). One design drives every widget family through one renderer. This is the hub's published
// `WidgetDesign` v1 (`@dominevo/types`, `WidgetDesignSchema`) exactly: kebab-case template and tap ids, a `bindings`
// array, a per-design `version`. There is no other shape. The app validates the list against the published schema before
// it writes it, so the words below are the schema's; an unknown template or family word still decodes into a harmless
// case (a design newer than this build draws a notice, never fails the list).

/// Where one number or state comes from: a device, optionally one capability and a path inside its state. `key` names
/// the pick inside its design.
public struct WidgetBinding: Codable, Equatable, Hashable, Sendable {
  public let key: String
  public let deviceId: Int
  public let cap: String?
  public let path: String?
  /// The caption of this pick inside a `multi` widget. NOT in the published `WidgetBindingSchema` yet: the decode
  /// tolerates its absence (the row then falls back to `key`), and reads it the day the hub adds it.
  public let label: String?

  public init(key: String = "main", deviceId: Int, cap: String? = nil, path: String? = nil, label: String? = nil) {
    self.key = key
    self.deviceId = deviceId
    self.cap = cap
    self.path = path
    self.label = label
  }

  /// What a multi row is called: its label, else its key, never the default key `main` (a lone unnamed pick).
  public var caption: String? {
    if let label, !label.isEmpty { return label }
    return key.isEmpty || key == "main" ? nil : key
  }
}

/// How many bindings a `multi` widget reads and draws at most (the largest family shows four).
public enum WidgetMulti {
  public static let maxRows = 4
}

public enum WidgetTemplate: Equatable, Sendable, Codable {
  case deviceState, value, gauge
  /// A camera's latest picture, and several readings in one widget.
  case cameraSnapshot, multi
  /// A word the published schema does not (yet) have: the widget draws the same notice, never crashes.
  case unsupported(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "device-state": self = .deviceState
    case "value": self = .value
    case "gauge": self = .gauge
    case "camera-snapshot": self = .cameraSnapshot
    case "multi": self = .multi
    default: self = .unsupported(word)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .deviceState: try container.encode("device-state")
    case .value: try container.encode("value")
    case .gauge: try container.encode("gauge")
    case .cameraSnapshot: try container.encode("camera-snapshot")
    case .multi: try container.encode("multi")
    case .unsupported(let word): try container.encode(word)
    }
  }
}

/// The widget families a design may be offered in (`WIDGET_FAMILIES`).
public enum WidgetFamilyName: Equatable, Sendable, Codable {
  case small, medium, accessoryCircular, accessoryRectangular, accessoryInline, accessoryCorner
  case unsupported(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "small": self = .small
    case "medium": self = .medium
    case "accessoryCircular": self = .accessoryCircular
    case "accessoryRectangular": self = .accessoryRectangular
    case "accessoryInline": self = .accessoryInline
    case "accessoryCorner": self = .accessoryCorner
    default: self = .unsupported(word)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .small: try container.encode("small")
    case .medium: try container.encode("medium")
    case .accessoryCircular: try container.encode("accessoryCircular")
    case .accessoryRectangular: try container.encode("accessoryRectangular")
    case .accessoryInline: try container.encode("accessoryInline")
    case .accessoryCorner: try container.encode("accessoryCorner")
    case .unsupported(let word): try container.encode(word)
    }
  }
}

/// How the widget is coloured: a palette entry (`colorRole`) and/or a device category (`TileKind` vocabulary), plus the
/// catalog icon key. Nothing here is a colour value; the renderer takes colours from the app palette only, so an entry
/// the app palette has no role for falls to the category's role, then to the accent.
public struct WidgetStyle: Codable, Equatable, Sendable {
  public let category: String?
  public let colorRole: String?
  public let icon: String?

  public init(category: String? = nil, colorRole: String? = nil, icon: String? = nil) {
    self.category = category
    self.colorRole = colorRole
    self.icon = icon
  }

  /// The category an entry id stands for when it is also a category word ("lock", "sensor", "cover", "switch").
  private var entryCategory: ControlCategory? {
    guard let colorRole else { return nil }
    let category = ControlCategory.of(colorRole)
    return category == .other ? nil : category
  }

  /// A palette role named outright wins; then an entry that is a category word; then the category; then the accent.
  public func paletteRole(state: String?) -> PaletteRole {
    if let colorRole, let named = PaletteRole.named(colorRole) { return named }
    if let entry = entryCategory { return entry.role(state: state) }
    if let category { return ControlCategory.of(category).role(state: state) }
    return .primary
  }

  /// Whether the tile is drawn lit (category colour over the surface) for this state.
  public func isLit(state: String?) -> Bool {
    if let category { return ControlCategory.of(category).isLit(state: state) }
    if let entry = entryCategory { return entry.isLit(state: state) }
    return colorRole != nil
  }
}

extension PaletteRole {
  public static func named(_ name: String) -> PaletteRole? {
    switch name {
    case "warning": return .warning
    case "success": return .success
    case "danger": return .danger
    case "info": return .info
    case "primary": return .primary
    case "live": return .live
    case "favourite": return .favourite
    default: return nil
    }
  }
}

public struct WidgetFormat: Codable, Equatable, Sendable {
  public let unit: String?
  public let precision: Int?

  public init(unit: String? = nil, precision: Int? = nil) {
    self.unit = unit
    self.precision = precision
  }
}

/// One end of a gauge: a number, or another device's value (a tank's capacity, a thermostat's setpoint range).
/// `{kind:'fixed', value}` | `{kind:'device', binding}`.
public enum WidgetRangeEnd: Equatable, Sendable, Codable {
  case fixed(Double)
  case device(WidgetBinding)

  private enum Key: String, CodingKey { case kind, value, binding }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "fixed": self = .fixed(try container.decode(Double.self, forKey: .value))
    case "device": self = .device(try container.decode(WidgetBinding.self, forKey: .binding))
    case let other:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown range kind \(other)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .fixed(let value):
      try container.encode("fixed", forKey: .kind)
      try container.encode(value, forKey: .value)
    case .device(let binding):
      try container.encode("device", forKey: .kind)
      try container.encode(binding, forKey: .binding)
    }
  }

  /// The binding this end needs read, if any.
  public var binding: WidgetBinding? {
    if case .device(let binding) = self { return binding }
    return nil
  }
}

/// A gauge's bounds. An end that is absent, or whose kind this app does not know, reads as missing: the gauge then
/// draws the value without an arc.
public struct WidgetRange: Codable, Equatable, Sendable {
  public let min: WidgetRangeEnd?
  public let max: WidgetRangeEnd?

  public init(min: WidgetRangeEnd? = nil, max: WidgetRangeEnd? = nil) {
    self.min = min
    self.max = max
  }

  private enum Key: String, CodingKey { case min, max }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    min = try? container.decodeIfPresent(WidgetRangeEnd.self, forKey: .min)
    max = try? container.decodeIfPresent(WidgetRangeEnd.self, forKey: .max)
  }
}

public enum WidgetTap: Equatable, Sendable, Codable {
  case openDevice, openCameraLive, openApp, primaryAction

  public init(from decoder: Decoder) throws {
    switch try decoder.singleValueContainer().decode(String.self) {
    case "open-device": self = .openDevice
    case "open-camera-live": self = .openCameraLive
    case "primary-action": self = .primaryAction
    // An unknown tap opens the app: it never runs anything.
    default: self = .openApp
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .openDevice: try container.encode("open-device")
    case .openCameraLive: try container.encode("open-camera-live")
    case .openApp: try container.encode("open-app")
    case .primaryAction: try container.encode("primary-action")
    }
  }
}

public struct WidgetDesign: Codable, Equatable, Sendable, Identifiable {
  /// The one design version this build reads (`WidgetDesignSchema.version`); another number fails the decode.
  public static let supportedVersion = 1

  public let version: Int
  public let id: String
  public let name: String
  public let families: [WidgetFamilyName]
  public let template: WidgetTemplate
  public let bindings: [WidgetBinding]
  public let style: WidgetStyle
  public let format: WidgetFormat
  public let range: WidgetRange?
  public let tap: WidgetTap

  public init(
    id: String, name: String, families: [WidgetFamilyName], template: WidgetTemplate,
    bindings: [WidgetBinding], style: WidgetStyle = WidgetStyle(), format: WidgetFormat = WidgetFormat(),
    range: WidgetRange? = nil, tap: WidgetTap = .openApp
  ) {
    self.version = Self.supportedVersion
    self.id = id
    self.name = name
    self.families = families
    self.template = template
    self.bindings = bindings
    self.style = style
    self.format = format
    self.range = range
    self.tap = tap
  }

  private enum Key: String, CodingKey { case version, id, name, families, template, bindings, style, format, range, tap }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    version = try container.decode(Int.self, forKey: .version)
    guard version == Self.supportedVersion else {
      throw DecodingError.dataCorruptedError(
        forKey: .version, in: container, debugDescription: "unsupported design version \(version)")
    }
    id = try container.decode(String.self, forKey: .id)
    name = try container.decode(String.self, forKey: .name)
    families = try container.decode([WidgetFamilyName].self, forKey: .families)
    template = try container.decode(WidgetTemplate.self, forKey: .template)
    bindings = try container.decode([WidgetBinding].self, forKey: .bindings)
    style = try container.decodeIfPresent(WidgetStyle.self, forKey: .style) ?? WidgetStyle()
    format = try container.decodeIfPresent(WidgetFormat.self, forKey: .format) ?? WidgetFormat()
    range = try container.decodeIfPresent(WidgetRange.self, forKey: .range)
    tap = try container.decodeIfPresent(WidgetTap.self, forKey: .tap) ?? .openApp
  }

  /// The value a template is about: the first binding the operator picked.
  public var primary: WidgetBinding? { bindings.first }

  /// Every binding one render reads, in a stable order: the primary one, then a device-bound min and max. A `multi`
  /// design reads its first `WidgetMulti.maxRows` picks; a camera snapshot reads no value (the picture is its own read).
  public var readPlan: [WidgetBinding] {
    switch template {
    case .cameraSnapshot: return []
    case .multi: return Array(bindings.prefix(WidgetMulti.maxRows))
    default: return [primary, range?.min?.binding, range?.max?.binding].compactMap { $0 }
    }
  }
}

/// The designs the operator made, as the hub keeps them (`viewer.widgets`, `WidgetDesignList`): the list a widget picks
/// from. `slot` is the only addition, stamped by the app when it writes the file.
public struct WidgetDesignList: Codable, Equatable, Sendable {
  public let designs: [WidgetDesign]
  /// The push slot of the hub these designs belong to (`PushSlot.id`): the widget reads values with that hub's
  /// credential. Absent: the first usable slot.
  public let slot: String?

  public init(designs: [WidgetDesign], slot: String? = nil) {
    self.designs = designs
    self.slot = slot
  }

  public static func decode(_ data: Data) -> WidgetDesignList? {
    try? JSONDecoder().decode(WidgetDesignList.self, from: data)
  }

  public func encode() -> Data? { try? JSONEncoder().encode(self) }
}
