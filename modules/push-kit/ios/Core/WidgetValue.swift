import Foundation

// What the hub answers for a widget's bindings (`deviceTiles.readValues`), and the seam the widget reads through. The
// hub client is `HubWidgetValueSource` (WidgetValueWire.swift); a fixture source lives in the tests only.

/// A JSON scalar: a number (measurements, always in the quantity's BASE unit), a text (a state) or a flag.
public enum WidgetScalar: Equatable, Sendable, Codable {
  case number(Double)
  case text(String)
  case flag(Bool)

  public init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    if let flag = try? container.decode(Bool.self) { self = .flag(flag); return }
    if let number = try? container.decode(Double.self) { self = .number(number); return }
    self = .text(try container.decode(String.self))
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .number(let value): try container.encode(value)
    case .text(let value): try container.encode(value)
    case .flag(let value): try container.encode(value)
    }
  }

  public var number: Double? {
    if case .number(let value) = self, value.isFinite { return value }
    return nil
  }

  public var text: String? {
    if case .text(let value) = self { return value }
    return nil
  }
}

public struct WidgetValueDisplay: Codable, Equatable, Sendable {
  public let unit: String?
  public let precision: Int?

  public init(unit: String? = nil, precision: Int? = nil) {
    self.unit = unit
    self.precision = precision
  }
}

/// Why a read has no value. A reason this app does not know reads as `readFailed`.
public enum WidgetValueReason: Equatable, Sendable, Codable {
  case notVisible, noBinding, noValue, readFailed

  public init(from decoder: Decoder) throws {
    switch try decoder.singleValueContainer().decode(String.self) {
    case "not-visible": self = .notVisible
    case "no-binding": self = .noBinding
    case "no-value": self = .noValue
    default: self = .readFailed
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .notVisible: try container.encode("not-visible")
    case .noBinding: try container.encode("no-binding")
    case .noValue: try container.encode("no-value")
    case .readFailed: try container.encode("read-failed")
    }
  }
}

/// The change of a reading over a window: `delta` in the quantity's base unit, `from` the reading at the window's start.
public struct WidgetValueTrend: Codable, Equatable, Sendable {
  public let delta: Double
  public let window: WidgetTrendWindow
  public let from: Double

  public init(delta: Double, window: WidgetTrendWindow, from: Double) {
    self.delta = delta
    self.window = window
    self.from = from
  }
}

/// The lowest and highest a value had today, in its base unit. "Today" is the hub's day: the hub says which one it answered.
public struct WidgetValueToday: Codable, Equatable, Sendable {
  public let min: Double
  public let max: Double

  public init(min: Double, max: Double) {
    self.min = min
    self.max = max
  }

  func of(_ extreme: WidgetDayExtreme) -> Double { extreme == .min ? min : max }
}

public struct WidgetValue: Codable, Equatable, Sendable {
  public let value: WidgetScalar?
  public let quantity: String?
  public let display: WidgetValueDisplay?
  public let reason: WidgetValueReason?
  /// A short history of the reading, oldest first, in the same base unit (a sparkline draws it). Absent when the source keeps none.
  public let series: [Double]?
  /// What a `device.run` button bound to this value runs. The hub produces it; a command this build cannot read is absent.
  public let command: WidgetCommand?
  /// How the value moved over the window the source asked (`trendWindow`). Absent when the hub did not answer one: a design
  /// then draws no trend, never a zero change.
  public let trend: WidgetValueTrend?
  /// The day's extremes, for a source that asked them. Absent when the hub has no history of the value, or does not know the field.
  public let today: WidgetValueToday?

  public init(
    value: WidgetScalar?, quantity: String? = nil, display: WidgetValueDisplay? = nil, reason: WidgetValueReason? = nil,
    series: [Double]? = nil, command: WidgetCommand? = nil, trend: WidgetValueTrend? = nil,
    today: WidgetValueToday? = nil
  ) {
    self.today = today
    self.trend = trend
    self.command = command
    self.series = series
    self.value = value
    self.quantity = quantity
    self.display = display
    self.reason = reason
  }

  private enum Key: String, CodingKey { case value, quantity, display, reason, series, command, trend, today }

  /// Read as the synthesized decoder did, except `command`: one this build cannot read is dropped, never the reading.
  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    value = try container.decodeIfPresent(WidgetScalar.self, forKey: .value)
    quantity = try container.decodeIfPresent(String.self, forKey: .quantity)
    display = try container.decodeIfPresent(WidgetValueDisplay.self, forKey: .display)
    reason = try container.decodeIfPresent(WidgetValueReason.self, forKey: .reason)
    series = try container.decodeIfPresent([Double].self, forKey: .series)
    // A slot in hub data is never believed: only the viewer stamps the hub a command was read from (`stamped(slot:)`).
    let decoded: WidgetCommand? = container.optionalToken(.command)
    command = decoded?.stamped(slot: nil)
    // A trend this build cannot read (a window it does not know) is dropped, never the reading.
    trend = container.optionalToken(.trend)
    today = container.optionalToken(.today)
  }

  /// The same value, its command stamped with the hub it was read from.
  public func stamped(slot: String?) -> WidgetValue {
    WidgetValue(
      value: value, quantity: quantity, display: display, reason: reason, series: series, command: command?.stamped(slot: slot),
      trend: trend, today: today)
  }

  /// The same value, its command drawn from a tile that stands in for `choiceFrom` (planning#1420).
  public func choosing(_ choiceFrom: Int?) -> WidgetValue {
    WidgetValue(
      value: value, quantity: quantity, display: display, reason: reason, series: series, command: command?.choosing(choiceFrom),
      trend: trend, today: today)
  }

  /// A read that produced nothing: drawn as "—", never as a zero.
  public static func missing(_ reason: WidgetValueReason = .noValue) -> WidgetValue {
    WidgetValue(value: nil, reason: reason)
  }

  public static let none = WidgetValue.missing()

  public var number: Double? { value?.number }
}

/// One answer per asked source, in the order asked. Only a source of a value kind is asked (`WidgetSourceKind.readsValue`).
public protocol WidgetValueSource: Sendable {
  func values(for sources: [WidgetSource]) async -> [WidgetValue]
}
