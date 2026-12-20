import Foundation

/// Units the widget converts from a quantity's BASE unit to the one the operator wants shown. The base units are the
/// hub's read contract: temperature degC, power W, energy Wh, percent %, pressure Pa, length m. A quantity or unit not
/// listed here is never converted: the number is shown as the hub sent it, with the unit text as given.
public enum WidgetUnits {
  /// `base = shown * factor + offset`.
  private struct Scale {
    let factor: Double
    let offset: Double
  }

  private static let scales: [String: [String: Scale]] = [
    "temperature": [
      "°C": Scale(factor: 1, offset: 0),
      "°F": Scale(factor: 5.0 / 9.0, offset: -32.0 * 5.0 / 9.0),
      "K": Scale(factor: 1, offset: -273.15),
    ],
    "power": ["W": Scale(factor: 1, offset: 0), "kW": Scale(factor: 1000, offset: 0), "MW": Scale(factor: 1_000_000, offset: 0)],
    "energy": ["Wh": Scale(factor: 1, offset: 0), "kWh": Scale(factor: 1000, offset: 0), "MWh": Scale(factor: 1_000_000, offset: 0)],
    "percent": ["%": Scale(factor: 1, offset: 0)],
    "pressure": [
      "Pa": Scale(factor: 1, offset: 0), "hPa": Scale(factor: 100, offset: 0), "mbar": Scale(factor: 100, offset: 0),
      "kPa": Scale(factor: 1000, offset: 0), "bar": Scale(factor: 100_000, offset: 0),
      "psi": Scale(factor: 6894.757, offset: 0), "mmHg": Scale(factor: 133.322, offset: 0),
    ],
    "length": [
      "m": Scale(factor: 1, offset: 0), "mm": Scale(factor: 0.001, offset: 0), "cm": Scale(factor: 0.01, offset: 0),
      "km": Scale(factor: 1000, offset: 0), "in": Scale(factor: 0.0254, offset: 0), "ft": Scale(factor: 0.3048, offset: 0),
      "mi": Scale(factor: 1609.344, offset: 0),
    ],
  ]

  private static let aliases = ["C": "°C", "F": "°F", "°K": "K", "w": "W", "kw": "kW", "wh": "Wh", "kwh": "kWh"]

  public static func canonical(_ unit: String) -> String { aliases[unit] ?? unit }

  /// A number typed in `unit`, in the quantity's base unit; nil when this quantity/unit pair is not one the table knows.
  public static func toBase(_ shown: Double, quantity: String?, from unit: String) -> Double? {
    guard let quantity, let scale = scales[quantity]?[canonical(unit)] else { return nil }
    return shown * scale.factor + scale.offset
  }

  /// The number in `unit`, or nil when this quantity/unit pair is not one the table knows.
  public static func convert(_ base: Double, quantity: String?, to unit: String) -> Double? {
    guard let quantity, let scale = scales[quantity]?[canonical(unit)] else { return nil }
    return (base - scale.offset) / scale.factor
  }
}

public enum WidgetFormatter {
  /// What a missing value draws. Never a zero.
  public static let dash = "—"

  /// The number with `precision` fraction digits (the locale's separator), or as many as it needs up to one when no
  /// precision is asked. A negative precision counts as none.
  public static func number(_ value: Double, precision: Int?, locale: Locale = .current) -> String {
    guard value.isFinite else { return dash }
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    // Half up, as a person rounds: the default (half even) turns 1234.5 into 1234.
    formatter.roundingMode = .halfUp
    if let precision {
      let digits = Swift.max(0, Swift.min(precision, 6))
      formatter.minimumFractionDigits = digits
      formatter.maximumFractionDigits = digits
    } else {
      formatter.minimumFractionDigits = 0
      formatter.maximumFractionDigits = 1
    }
    return formatter.string(from: NSNumber(value: value)) ?? dash
  }

  /// A unit hugs the number when it is a symbol (`%`, `°C`); a word-like unit is set apart.
  public static func joined(_ number: String, unit: String?) -> String {
    guard let unit, !unit.isEmpty else { return number }
    let tight = unit.hasPrefix("%") || unit.hasPrefix("°")
    return tight ? "\(number)\(unit)" : "\(number)\u{00A0}\(unit)"
  }

  /// The unit the value is drawn in: the design's own, else the hub's display unit.
  public static func unit(_ value: WidgetValue, format: WidgetFormat) -> String? {
    format.unit ?? value.display?.unit
  }

  /// The numeric value converted for display and formatted with its unit; "—" when there is no number.
  public static func measurement(_ value: WidgetValue, format: WidgetFormat, locale: Locale = .current) -> String {
    guard let base = value.number else { return dash }
    let unit = unit(value, format: format)
    let shown = unit.flatMap { WidgetUnits.convert(base, quantity: value.quantity, to: $0) } ?? base
    let precision = format.precision ?? value.display?.precision
    return joined(number(shown, precision: precision, locale: locale), unit: unit)
  }

  /// The number alone (no unit), in the display unit: what a gauge centre or an accessory circle shows.
  public static func bareNumber(_ value: WidgetValue, format: WidgetFormat, locale: Locale = .current) -> String {
    guard let base = value.number else { return dash }
    let unit = unit(value, format: format)
    let shown = unit.flatMap { WidgetUnits.convert(base, quantity: value.quantity, to: $0) } ?? base
    return number(shown, precision: format.precision ?? value.display?.precision, locale: locale)
  }
}

public enum WidgetGauge {
  /// The fraction of the arc to fill, clamped to 0...1. nil (draw the value without an arc) when the value, the
  /// minimum or the maximum is missing or not finite, or when max <= min. All three are in the same (base) unit.
  public static func fraction(value: Double?, min: Double?, max: Double?) -> Double? {
    guard let value, let min, let max, value.isFinite, min.isFinite, max.isFinite, max > min else { return nil }
    let fraction = (value - min) / (max - min)
    guard fraction.isFinite else { return nil }
    return Swift.min(Swift.max(fraction, 0), 1)
  }

  /// How far through a time window the clock is: 0 at `from`, 1 at `to`, clamped. nil for a window with no length.
  public static func fraction(now: Date, from: Date, to: Date) -> Double? {
    fraction(value: now.timeIntervalSince(from), min: 0, max: to.timeIntervalSince(from))
  }

  /// An end in the BASE unit. A fixed end is typed in the display unit (the one the format names, else the hub's), so it
  /// is converted back to base; a source-bound end is the number read, already base. A fixed end with no known unit
  /// conversion is taken as it is.
  public static func bound(_ end: WidgetRangeEnd?, read: WidgetValue?, primary: WidgetValue, format: WidgetFormat) -> Double? {
    switch end {
    case .fixed(let value):
      guard value.isFinite else { return nil }
      let unit = WidgetFormatter.unit(primary, format: format)
      return unit.flatMap { WidgetUnits.toBase(value, quantity: primary.quantity, from: $0) } ?? value
    case .source: return read?.number
    case nil: return nil
    }
  }
}

extension WidgetGauge {
  /// The fraction a source's gauge draws given everything read: its range ends are fixed numbers or other sources.
  public static func fraction(source: WidgetSource, values: [String: WidgetValue]) -> Double? {
    guard let primary = values[source.key] else { return nil }
    func read(_ end: WidgetRangeEnd?) -> WidgetValue? {
      if case .source(let key) = end { return values[key] }
      return nil
    }
    return fraction(
      value: primary.number,
      min: bound(source.range?.min, read: read(source.range?.min), primary: primary, format: source.format),
      max: bound(source.range?.max, read: read(source.range?.max), primary: primary, format: source.format))
  }
}
