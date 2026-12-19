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

public struct WidgetValue: Codable, Equatable, Sendable {
  public let value: WidgetScalar?
  public let quantity: String?
  public let display: WidgetValueDisplay?
  public let reason: WidgetValueReason?
  /// A short history of the reading, oldest first, in the same base unit (a sparkline draws it). Absent when the source keeps none.
  public let series: [Double]?

  public init(
    value: WidgetScalar?, quantity: String? = nil, display: WidgetValueDisplay? = nil, reason: WidgetValueReason? = nil,
    series: [Double]? = nil
  ) {
    self.series = series
    self.value = value
    self.quantity = quantity
    self.display = display
    self.reason = reason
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
