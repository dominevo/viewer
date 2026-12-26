import Foundation

/// The words a widget draws, from the `native.widget.*` catalog.
public enum WidgetText {
  public static func pickDesign(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.pickDesign", [:], preferredLanguages: preferredLanguages)
  }

  /// The empty state of the design widget when the app has written no design to pick from.
  public static func createInApp(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.createInApp", [:], preferredLanguages: preferredLanguages)
  }

  /// The Devices widgets' empty states: nothing picked yet, and the hub could not be read.
  public static func devicesPick(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.devices.pick", [:], preferredLanguages: preferredLanguages)
  }

  public static func devicesUnavailable(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.devices.unavailable", [:], preferredLanguages: preferredLanguages)
  }

  /// How many picked devices the Devices grid has no place for: what a screen reader says for its "+N".
  public static func devicesMore(_ count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.devices.more", ["count": String(count)], preferredLanguages: preferredLanguages)
  }

  /// Said where the day's lowest and highest would be, when the hub has none to give.
  public static func todayMissing(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.todayMissing", [:], preferredLanguages: preferredLanguages)
  }

  /// Said by a screen reader for the lowest and the highest of a range or of a chart.
  public static func spokenMinimum(_ value: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.spoken.minimum", ["value": value], preferredLanguages: preferredLanguages)
  }

  public static func spokenMaximum(_ value: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.spoken.maximum", ["value": value], preferredLanguages: preferredLanguages)
  }

  public static func unsupported(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("widget.unsupported", [:], preferredLanguages: preferredLanguages)
  }

  /// A device state in words. A state the catalog has no word for is shown as the hub spelled it; a missing state is
  /// the dash.
  public static func state(_ state: String?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let state, !state.isEmpty else { return WidgetFormatter.dash }
    let key = "widget.state.\(state)"
    let word = NativeText.text(key, [:], preferredLanguages: preferredLanguages)
    return word == key ? state : word
  }
}
