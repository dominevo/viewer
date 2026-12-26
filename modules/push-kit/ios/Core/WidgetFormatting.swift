import Foundation

/// Units the widget converts from a quantity's BASE unit to the one the operator wants shown. The quantities and their base
/// units are the hub's read contract (`QUANTITY_BASE` in `@dominevo/types`): degC, hPa, m/s, mm, W, kWh and so on; the unit
/// with factor 1 is the base. A quantity not listed here has one unit only and is never converted. The designer offers
/// exactly these units (`unit-scales.ts`, pinned to this table and to the hub's by a spec).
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
    "pressure": [
      "hPa": Scale(factor: 1, offset: 0),
      "mbar": Scale(factor: 1, offset: 0),
      "kPa": Scale(factor: 10, offset: 0),
      "Pa": Scale(factor: 0.01, offset: 0),
      "bar": Scale(factor: 1000, offset: 0),
      "inHg": Scale(factor: 33.8639, offset: 0),
      "mmHg": Scale(factor: 1.33322, offset: 0),
      "psi": Scale(factor: 68.9476, offset: 0),
    ],
    "speed": [
      "m/s": Scale(factor: 1, offset: 0),
      "km/h": Scale(factor: 1.0 / 3.6, offset: 0),
      "mph": Scale(factor: 0.44704, offset: 0),
      "kn": Scale(factor: 0.514444, offset: 0),
    ],
    "precipitation": [
      "mm": Scale(factor: 1, offset: 0),
      "cm": Scale(factor: 10, offset: 0),
      "in": Scale(factor: 25.4, offset: 0),
    ],
    "precipitation-rate": [
      "mm/h": Scale(factor: 1, offset: 0),
      "in/h": Scale(factor: 25.4, offset: 0),
    ],
    "length": [
      "m": Scale(factor: 1, offset: 0),
      "mm": Scale(factor: 0.001, offset: 0),
      "cm": Scale(factor: 0.01, offset: 0),
      "km": Scale(factor: 1000, offset: 0),
      "in": Scale(factor: 0.0254, offset: 0),
      "ft": Scale(factor: 0.3048, offset: 0),
      "mi": Scale(factor: 1609.344, offset: 0),
    ],
    "power": [
      "W": Scale(factor: 1, offset: 0),
      "kW": Scale(factor: 1000, offset: 0),
    ],
    "energy": [
      "kWh": Scale(factor: 1, offset: 0),
      "Wh": Scale(factor: 0.001, offset: 0),
      "MWh": Scale(factor: 1000, offset: 0),
    ],
    "voltage": [
      "V": Scale(factor: 1, offset: 0),
      "mV": Scale(factor: 0.001, offset: 0),
    ],
    "current": [
      "A": Scale(factor: 1, offset: 0),
      "mA": Scale(factor: 0.001, offset: 0),
    ],
    "mass": [
      "kg": Scale(factor: 1, offset: 0),
      "g": Scale(factor: 0.001, offset: 0),
      "lb": Scale(factor: 0.453592, offset: 0),
      "oz": Scale(factor: 0.0283495, offset: 0),
    ],
    "volume": [
      "L": Scale(factor: 1, offset: 0),
      "mL": Scale(factor: 0.001, offset: 0),
      "gal": Scale(factor: 3.785411784, offset: 0),
    ],
    "duration": [
      "s": Scale(factor: 1, offset: 0),
      "min": Scale(factor: 60, offset: 0),
      "h": Scale(factor: 3600, offset: 0),
      "d": Scale(factor: 86400, offset: 0),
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
  /// `trimmed` drops the zeros that say nothing (a gauge end is "5", not "5.0").
  public static func number(_ value: Double, precision: Int?, trimmed: Bool = false, locale: Locale = .current) -> String {
    guard value.isFinite else { return dash }
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    // Half up, as a person rounds: the default (half even) turns 1234.5 into 1234.
    formatter.roundingMode = .halfUp
    if let precision {
      let digits = Swift.max(0, Swift.min(precision, 6))
      formatter.minimumFractionDigits = trimmed ? 0 : digits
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

  /// The unit the value is drawn in: the design's own, else the hub's display unit. A design's unit the reading's quantity
  /// cannot be converted to (it was picked for another value) is not written beside a number it does not belong to.
  public static func unit(_ value: WidgetValue, format: WidgetFormat) -> String? {
    guard let asked = format.unit else { return value.display?.unit }
    guard let quantity = value.quantity, let hub = value.display?.unit, WidgetUnits.canonical(asked) != WidgetUnits.canonical(hub) else { return asked }
    return WidgetUnits.convert(0, quantity: quantity, to: asked) == nil ? hub : asked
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

  /// Another number in `value`'s own quantity (a range end, a series point; base unit in), formatted the way the value is.
  public static func bareNumber(_ base: Double, like value: WidgetValue, format: WidgetFormat, locale: Locale = .current) -> String {
    let shown = unit(value, format: format).flatMap { WidgetUnits.convert(base, quantity: value.quantity, to: $0) } ?? base
    return number(shown, precision: format.precision ?? value.display?.precision, locale: locale)
  }

  /// A gauge end (base unit in) in the unit the value is shown in, without the zeros the value keeps.
  public static func end(_ base: Double, like value: WidgetValue, format: WidgetFormat, locale: Locale = .current) -> String {
    let shown = unit(value, format: format).flatMap { WidgetUnits.convert(base, quantity: value.quantity, to: $0) } ?? base
    return number(shown, precision: format.precision ?? value.display?.precision, trimmed: true, locale: locale)
  }

  /// The ends of a gauge as whole numbers, never "-0": the nearest ones (half away from zero), but never one that leaves out
  /// a value inside the exact range. A value of 12.4 at a maximum of 12.4 is written under 13, not over 12. What is compared
  /// is what is read, so with the decimals of the value.
  static func wholeRange(low: Double?, high: Double?, like value: WidgetValue, format: WidgetFormat, locale: Locale = .current) -> DrawWholeEnds {
    let unit = unit(value, format: format)
    let scale = pow(10, Double(max(0, min(format.precision ?? value.display?.precision ?? 1, 6))))
    func shown(_ base: Double) -> Double { unit.flatMap { WidgetUnits.convert(base, quantity: value.quantity, to: $0) } ?? base }
    func read(_ base: Double) -> Double { (shown(base) * scale).rounded() / scale }
    func whole(_ base: Double?, isHigh: Bool) -> String {
      guard let base else { return "" }
      let end = shown(base), nearest = end.rounded()
      let contradicts = value.number.map(read).map { reading in
        isHigh ? reading <= read(base) && reading > nearest : reading >= read(base) && reading < nearest
      } ?? false
      let rounded = contradicts ? end.rounded(isHigh ? .up : .down) : nearest
      return number(rounded == 0 ? 0 : rounded, precision: 0, locale: locale)
    }
    return DrawWholeEnds(low: whole(low, isHigh: false), high: whole(high, isHigh: true))
  }

  /// A change of the value over a window, signed (`+0.8 °C`, `-1.5 °C`, `0 °C`): a difference converts by the unit's scale
  /// alone, never its offset (a 1 °C step is 1.8 °F, not 33.8). A quantity without a table is shown as the hub sent it.
  /// `bare` leaves the unit out, for a change beside a value that has it.
  public static func change(_ delta: Double, like value: WidgetValue, format: WidgetFormat, bare: Bool = false, locale: Locale = .current) -> String {
    let unit = unit(value, format: format)
    let shown = unit.flatMap { unit in
      WidgetUnits.convert(delta, quantity: value.quantity, to: unit).flatMap { moved in
        WidgetUnits.convert(0, quantity: value.quantity, to: unit).map { moved - $0 }
      }
    } ?? delta
    let digits = number(shown, precision: format.precision ?? value.display?.precision, locale: locale)
    let signed = shown > 0 && digits != dash && !digits.hasPrefix("-") ? "+\(digits)" : digits
    return bare ? signed : joined(signed, unit: unit)
  }
}

public enum WidgetSeries {
  /// The index of the lowest point (the FIRST when several are equal) and of the highest (the LAST). nil below two points:
  /// one point has no extremes to mark.
  public static func extremes(_ points: [Double]) -> (low: Int, high: Int)? {
    guard points.count >= 2, points.allSatisfy(\.isFinite) else { return nil }
    var low = 0
    var high = 0
    for (index, point) in points.enumerated() {
      if point < points[low] { low = index }
      if point >= points[high] { high = index }
    }
    return (low, high)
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
  /// is converted back to base; a source-bound end is the number read and today's end the day's extreme, both already base. A fixed end with no known unit
  /// conversion is taken as it is.
  public static func bound(_ end: WidgetRangeEnd?, read: WidgetValue?, primary: WidgetValue, format: WidgetFormat) -> Double? {
    switch end {
    case .fixed(let value):
      guard value.isFinite else { return nil }
      let unit = WidgetFormatter.unit(primary, format: format)
      return unit.flatMap { WidgetUnits.toBase(value, quantity: primary.quantity, from: $0) } ?? value
    case .source: return read?.number
    case .today(let extreme): return primary.today?.of(extreme)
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

  /// A range end in the BASE unit given everything read (a fixed number, or another source's reading).
  public static func end(_ end: WidgetRangeEnd?, source: WidgetSource, values: [String: WidgetValue]) -> Double? {
    guard let primary = values[source.key] else { return nil }
    var read: WidgetValue?
    if case .source(let key)? = end { read = values[key] }
    return bound(end, read: read, primary: primary, format: source.format)
  }

  /// The most thresholds a zones gauge draws: three bands, from the palette's info, success and danger.
  static let maxThresholds = 2

  /// The bands of a zones gauge: the range split at the thresholds the operator picked. Empty (the gauge draws as a bar)
  /// when there are none, more than the bands the palette has, or any end, threshold or the range itself cannot be read:
  /// a guessed split would colour the value wrongly. A threshold outside the range sits on its edge; the order of the
  /// thresholds does not matter.
  public static func zones(source: WidgetSource, values: [String: WidgetValue]) -> [DrawGaugeZone] {
    guard let ends = source.range?.zones, !ends.isEmpty, ends.count <= maxThresholds,
      let low = end(source.range?.min, source: source, values: values), let high = end(source.range?.max, source: source, values: values)
    else { return [] }
    let cuts = ends.compactMap { fraction(value: end($0, source: source, values: values), min: low, max: high) }
    guard cuts.count == ends.count else { return [] }
    let edges = [0] + cuts.sorted() + [1]
    let roles: [PaletteRole] = cuts.count == 2 ? [.info, .success, .danger] : [.success, .danger]
    return roles.indices.map { DrawGaugeZone(from: edges[$0], to: edges[$0 + 1], role: roles[$0]) }
  }
}
