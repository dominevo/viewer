import Foundation

/// Everything the renderer draws for one design and one set of values, decided here (pure, tested) so the SwiftUI
/// view only lays it out.
public struct WidgetContent: Equatable {
  public let title: String
  /// One line: value with its unit, or a state word. "—" when there is nothing to show.
  public let headline: String
  /// The number alone (a gauge centre, a circular accessory); the state word for a state template.
  public let number: String
  public let unit: String?
  /// The arc a gauge fills, 0...1; nil draws the value without an arc.
  public let fraction: Double?
  public let iconKey: String
  public let role: PaletteRole
  /// Drawn as a category-coloured tile (22% over the surface, 55% border) rather than a plain one.
  public let lit: Bool
  public let isGauge: Bool
  public let unsupported: Bool

  public static func make(
    design: WidgetDesign, values: WidgetDesignValues, locale: Locale = .current,
    preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WidgetContent {
    let icon = ControlIcon.resolve(local: nil, hub: design.style.icon, exists: { CatalogIcons.paths[$0] != nil })
    let iconKey: String
    switch icon {
    case .icon(let key): iconKey = key
    case .neutral: iconKey = ControlIcon.neutralKey
    }
    let primary = values.primary
    let state = stateWord(primary)
    let role = design.style.paletteRole(state: state)
    let lit = design.style.isLit(state: state)

    switch design.template {
    // camera-snapshot and multi are published templates this build does not draw: the notice, never a half render.
    case .unsupported, .cameraSnapshot, .multi:
      let notice = WidgetText.unsupported(preferredLanguages: preferredLanguages)
      return WidgetContent(
        title: design.name, headline: notice, number: WidgetFormatter.dash, unit: nil, fraction: nil, iconKey: iconKey,
        role: .primary, lit: false, isGauge: false, unsupported: true)
    case .deviceState:
      let word: String
      if let state { word = WidgetText.state(state, preferredLanguages: preferredLanguages) }
      else { word = WidgetFormatter.measurement(primary, format: design.format, locale: locale) }
      return WidgetContent(
        title: design.name, headline: word, number: word, unit: nil, fraction: nil, iconKey: iconKey, role: role,
        lit: lit, isGauge: false, unsupported: false)
    case .value, .gauge:
      let gauge = design.template == .gauge
      return WidgetContent(
        title: design.name, headline: WidgetFormatter.measurement(primary, format: design.format, locale: locale),
        number: WidgetFormatter.bareNumber(primary, format: design.format, locale: locale),
        unit: WidgetFormatter.unit(primary, format: design.format).map(WidgetUnits.canonical),
        fraction: gauge ? WidgetGauge.fraction(design: design, values: values) : nil, iconKey: iconKey, role: role,
        lit: false, isGauge: gauge, unsupported: false)
    }
  }

  /// A text value is its own state; a flag is on or off; a number has none.
  private static func stateWord(_ value: WidgetValue) -> String? {
    switch value.value {
    case .text(let text): return text
    case .flag(let on): return on ? "on" : "off"
    case .number, nil: return nil
    }
  }
}
