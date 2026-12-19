import Foundation

// The widget design (planning#1353): what the operator composes in Settings -> Widgets and the hub keeps in the account
// settings (`viewer.widgets`). One design drives every widget family through one renderer. v1 wire shape; every enum
// decodes an unknown word into a harmless case, so a hub newer than the app never makes a widget fail to load.

/// Where one number or state comes from: a device, optionally one capability and a path inside its state.
public struct WidgetBinding: Codable, Equatable, Hashable, Sendable {
  public let deviceId: Int
  public let cap: String?
  public let path: String?

  public init(deviceId: Int, cap: String? = nil, path: String? = nil) {
    self.deviceId = deviceId
    self.cap = cap
    self.path = path
  }
}

public enum WidgetTemplate: Equatable, Sendable, Codable {
  case deviceState, value, gauge
  /// A template this app does not know: the widget draws a notice, never crashes.
  case unsupported(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "deviceState": self = .deviceState
    case "value": self = .value
    case "gauge": self = .gauge
    default: self = .unsupported(word)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .deviceState: try container.encode("deviceState")
    case .value: try container.encode("value")
    case .gauge: try container.encode("gauge")
    case .unsupported(let word): try container.encode(word)
    }
  }
}

public enum WidgetFamilyName: Equatable, Sendable, Codable {
  case systemSmall, accessoryCircular, accessoryRectangular, accessoryInline
  case unsupported(String)

  public init(from decoder: Decoder) throws {
    let word = try decoder.singleValueContainer().decode(String.self)
    switch word {
    case "systemSmall": self = .systemSmall
    case "accessoryCircular": self = .accessoryCircular
    case "accessoryRectangular": self = .accessoryRectangular
    case "accessoryInline": self = .accessoryInline
    default: self = .unsupported(word)
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .systemSmall: try container.encode("systemSmall")
    case .accessoryCircular: try container.encode("accessoryCircular")
    case .accessoryRectangular: try container.encode("accessoryRectangular")
    case .accessoryInline: try container.encode("accessoryInline")
    case .unsupported(let word): try container.encode(word)
    }
  }
}

/// How the widget is coloured: a device category (`ControlCategory` vocabulary) or a palette role by name, plus the
/// catalog icon key. Nothing here is a colour value; the renderer takes colours from the palette only.
public struct WidgetStyle: Codable, Equatable, Sendable {
  public let category: String?
  public let role: String?
  public let icon: String?

  public init(category: String? = nil, role: String? = nil, icon: String? = nil) {
    self.category = category
    self.role = role
    self.icon = icon
  }

  /// A role named outright wins; otherwise the category's role; otherwise the accent.
  public func paletteRole(state: String?) -> PaletteRole {
    if let role, let named = PaletteRole.named(role) { return named }
    if let category { return ControlCategory.of(category).role(state: state) }
    return .primary
  }

  /// Whether the tile is drawn lit (category colour over the surface) for this state.
  public func isLit(state: String?) -> Bool {
    guard let category else { return role != nil }
    return ControlCategory.of(category).isLit(state: state)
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
    case "openDevice": self = .openDevice
    case "openCameraLive": self = .openCameraLive
    case "primaryAction": self = .primaryAction
    // An unknown tap opens the app: it never runs anything.
    default: self = .openApp
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .openDevice: try container.encode("openDevice")
    case .openCameraLive: try container.encode("openCameraLive")
    case .openApp: try container.encode("openApp")
    case .primaryAction: try container.encode("primaryAction")
    }
  }
}

public struct WidgetDesign: Codable, Equatable, Sendable, Identifiable {
  /// The binding key of the value a template is about.
  public static let primaryKey = "primary"

  public let id: String
  public let name: String
  public let families: [WidgetFamilyName]
  public let template: WidgetTemplate
  public let bindings: [String: WidgetBinding]
  public let style: WidgetStyle
  public let format: WidgetFormat
  public let range: WidgetRange?
  public let tap: WidgetTap

  public init(
    id: String, name: String, families: [WidgetFamilyName], template: WidgetTemplate,
    bindings: [String: WidgetBinding], style: WidgetStyle = WidgetStyle(), format: WidgetFormat = WidgetFormat(),
    range: WidgetRange? = nil, tap: WidgetTap = .openApp
  ) {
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

  private enum Key: String, CodingKey { case id, name, families, template, bindings, style, format, range, tap }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    id = try container.decode(String.self, forKey: .id)
    name = try container.decode(String.self, forKey: .name)
    families = try container.decodeIfPresent([WidgetFamilyName].self, forKey: .families) ?? []
    template = try container.decode(WidgetTemplate.self, forKey: .template)
    bindings = try container.decodeIfPresent([String: WidgetBinding].self, forKey: .bindings) ?? [:]
    style = try container.decodeIfPresent(WidgetStyle.self, forKey: .style) ?? WidgetStyle()
    format = try container.decodeIfPresent(WidgetFormat.self, forKey: .format) ?? WidgetFormat()
    range = try container.decodeIfPresent(WidgetRange.self, forKey: .range)
    tap = try container.decodeIfPresent(WidgetTap.self, forKey: .tap) ?? .openApp
  }

  public var primary: WidgetBinding? { bindings[Self.primaryKey] }

  /// Every binding one render reads, in a stable order: the primary one, then a device-bound min and max.
  public var readPlan: [WidgetBinding] {
    [primary, range?.min?.binding, range?.max?.binding].compactMap { $0 }
  }
}

/// The designs the operator made, as the hub keeps them (`viewer.widgets`): the list a widget picks from.
public struct WidgetDesignList: Codable, Equatable, Sendable {
  public static let currentVersion = 1

  public let version: Int
  public let designs: [WidgetDesign]
  /// The push slot of the hub these designs belong to (`PushSlot.id`): the widget reads values with that hub's
  /// credential. Absent: the first usable slot.
  public let slot: String?

  public init(version: Int = WidgetDesignList.currentVersion, designs: [WidgetDesign], slot: String? = nil) {
    self.version = version
    self.designs = designs
    self.slot = slot
  }

  public static func decode(_ data: Data) -> WidgetDesignList? {
    try? JSONDecoder().decode(WidgetDesignList.self, from: data)
  }

  public func encode() -> Data? { try? JSONEncoder().encode(self) }
}
