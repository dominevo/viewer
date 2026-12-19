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

  public init(
    value: WidgetScalar?, quantity: String? = nil, display: WidgetValueDisplay? = nil, reason: WidgetValueReason? = nil
  ) {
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

/// One answer per asked binding, in the order asked.
public protocol WidgetValueSource: Sendable {
  func values(for bindings: [WidgetBinding]) async -> [WidgetValue]
}

/// What one render draws from: the primary value and, for a gauge, a device-bound min and max; for a `multi` widget one
/// value per pick; for a camera snapshot the picture.
public struct WidgetDesignValues: Equatable, Sendable {
  public let primary: WidgetValue
  public let min: WidgetValue?
  public let max: WidgetValue?
  /// One answer per bound pick of a `multi` design, in binding order (empty for every other template).
  public let rows: [WidgetValue]
  /// The camera's latest JPEG; nil draws the camera's placeholder, never a stale or made-up picture.
  public let snapshot: Data?

  public init(
    primary: WidgetValue = .missing(.noBinding), min: WidgetValue? = nil, max: WidgetValue? = nil,
    rows: [WidgetValue] = [], snapshot: Data? = nil
  ) {
    self.primary = primary
    self.min = min
    self.max = max
    self.rows = rows
    self.snapshot = snapshot
  }

  /// The same values with a camera picture.
  public func with(snapshot: Data?) -> WidgetDesignValues {
    WidgetDesignValues(primary: primary, min: min, max: max, rows: rows, snapshot: snapshot)
  }

  /// One read for the whole design (`readPlan`), the answers laid back by position. A source that answers fewer
  /// items than asked leaves the rest missing with a read failure.
  public static func read(_ design: WidgetDesign, from source: WidgetValueSource) async -> WidgetDesignValues {
    let plan = design.readPlan
    if plan.isEmpty { return WidgetDesignValues() }
    let answers = await source.values(for: plan)
    if design.template == .multi {
      let rows = plan.indices.map { $0 < answers.count ? answers[$0] : WidgetValue.missing(.readFailed) }
      return WidgetDesignValues(primary: rows[0], rows: rows)
    }
    var next = 0
    func take() -> WidgetValue {
      defer { next += 1 }
      return next < answers.count ? answers[next] : .missing(.readFailed)
    }
    let primary = design.primary == nil ? WidgetValue.missing(.noBinding) : take()
    let min = design.range?.min?.binding == nil ? nil : take()
    let max = design.range?.max?.binding == nil ? nil : take()
    return WidgetDesignValues(primary: primary, min: min, max: max)
  }
}

