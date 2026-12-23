import Foundation

/// The temperature line of a climate or water heater cell of the expanded notification (planning#1524): the reading,
/// then what the device is set to. Pure: the cell only draws `shown` and hands `spoken` to VoiceOver.
///
/// - reading and target: `20,9° → 19°`; a range: `20,9° → 19–24,5°`;
/// - reading unknown: `→ 19°`; target unknown: `20,9°`; both unknown: no line;
/// - device off: the reading alone (the hub keeps the target, but it is not being pursued);
/// - at most one decimal, no trailing zero, the locale's decimal separator, never a thousands separator;
/// - `°C` prints as `°`, `°F` in full after a no-break space (`69,8 °F`); any other unit is no line;
/// - a value outside -100…300, or not a number, is unknown.
public enum ThermalLine {
  public struct Text: Equatable {
    /// What the cell draws.
    public let shown: String
    /// What VoiceOver says: the same values in words, never the arrow or the dash.
    public let spoken: String
  }

  /// The raw state that means the device is not heating or cooling at all.
  static let offState = "off"
  static let celsius = "°C"
  static let fahrenheit = "°F"
  /// The only units a line is printed in. Anything else is a field this build cannot read: no line.
  static let units: Set<String> = [celsius, fahrenheit]
  /// What a room or a tank can read, in either unit. A value outside is a sensor's sentinel or a fault: unknown.
  static let believable: ClosedRange<Double> = -100...300
  static let arrow = "→"
  /// The dash of a range, with a word joiner after it: a line that must wrap parts at the arrow, never inside the range.
  static let rangeDash = "–\u{2060}"
  static let noBreakSpace = "\u{00A0}"

  public static func line(
    _ thermal: CameraControls.Thermal?, state: String?, locale: Locale = .current,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> Text? {
    guard let thermal, units.contains(thermal.unit) else { return nil }
    let pursued = state != offState
    let current = thermal.current.flatMap { number($0, locale) }.map { $0 + suffix(thermal.unit) }
    let target = pursued ? self.target(of: thermal, locale: locale, preferredLanguages: preferredLanguages) : nil
    switch (current, target) {
    case (nil, nil): return nil
    case (let current?, nil): return Text(shown: current, spoken: current)
    case (nil, let target?): return Text(shown: "\(arrow) \(target.shown)", spoken: target.spoken)
    case (let current?, let target?):
      return Text(shown: "\(current) \(arrow) \(target.shown)", spoken: "\(current), \(target.spoken)")
    }
  }

  /// What the device is set to: one value, or a low and a high sharing one unit on the line.
  private static func target(of thermal: CameraControls.Thermal, locale: Locale, preferredLanguages: [String]) -> Text? {
    let unit = suffix(thermal.unit)
    if let value = thermal.target.flatMap({ number($0, locale) }) {
      return Text(
        shown: value + unit,
        spoken: NativeText.text("controls.thermal.setTo", ["value": value + unit], preferredLanguages: preferredLanguages))
    }
    if let range = thermal.targetRange, let low = number(range.low, locale), let high = number(range.high, locale) {
      return Text(
        shown: "\(low)\(rangeDash)\(high)\(unit)",
        spoken: NativeText.text(
          "controls.thermal.setBetween", ["low": low + unit, "high": high + unit], preferredLanguages: preferredLanguages))
    }
    return nil
  }

  /// Celsius is the bare degree sign; Fahrenheit is written in full and never parts from its number.
  private static func suffix(_ unit: String) -> String { unit == celsius ? "°" : noBreakSpace + unit }

  /// One decimal at most, a half rounding away from zero, and a value that rounds to zero losing its sign. A value that
  /// is not a number, or that no room or tank reaches, is unknown.
  private static func number(_ value: Double, _ locale: Locale) -> String? {
    guard value.isFinite, believable.contains(value) else { return nil }
    let tenths = (value * 10).rounded(.toNearestOrAwayFromZero)
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = 1
    return formatter.string(from: NSNumber(value: tenths == 0 ? 0 : tenths / 10))
  }
}
