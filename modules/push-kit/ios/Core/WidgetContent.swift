import Foundation

/// One line of a `multi` widget: a caption and the reading.
public struct WidgetRow: Equatable {
  public let caption: String?
  /// The reading with its unit, or a state word; "—" when there is none.
  public let headline: String
  /// The number alone, or the state word.
  public let number: String
}

extension WidgetFamilyName {
  /// How many rows of a `multi` widget this family has room for.
  public var multiRowLimit: Int {
    switch self {
    case .medium: return WidgetMulti.maxRows
    case .small: return 3
    case .accessoryRectangular, .accessoryInline, .accessoryCorner: return 2
    case .accessoryCircular, .unsupported: return 1
    }
  }
}

/// Everything the renderer draws for one design and one set of values, decided here (pure, tested) so the SwiftUI
/// view only lays it out.
public struct WidgetContent: Equatable {
  /// The rows of a `multi` widget, one per bound pick (up to `WidgetMulti.maxRows`); empty for every other template.
  public let rows: [WidgetRow]
  /// A camera snapshot: drawn as the picture (or the camera's placeholder).
  public let isSnapshot: Bool
  public func visibleRows(for family: WidgetFamilyName) -> [WidgetRow] { Array(rows.prefix(family.multiRowLimit)) }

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
    // A template word this build has never heard: the notice, never a half render.
    case .unsupported:
      let notice = WidgetText.unsupported(preferredLanguages: preferredLanguages)
      return WidgetContent(
        rows: [], isSnapshot: false, title: design.name, headline: notice, number: WidgetFormatter.dash, unit: nil,
        fraction: nil, iconKey: iconKey, role: .primary, lit: false, isGauge: false, unsupported: true)
    case .cameraSnapshot:
      return WidgetContent(
        rows: [], isSnapshot: true, title: design.name, headline: WidgetFormatter.dash, number: WidgetFormatter.dash,
        unit: nil, fraction: nil, iconKey: iconKey, role: .primary, lit: false, isGauge: false, unsupported: false)
    case .multi:
      // Each pick keeps the unit and precision the hub reports for it: one design-wide unit would be wrong across
      // a temperature and a percentage.
      let rows = design.bindings.prefix(WidgetMulti.maxRows).enumerated().map { index, binding -> WidgetRow in
        let value = index < values.rows.count ? values.rows[index] : WidgetValue.missing(.noValue)
        let word =
          stateWord(value).map { WidgetText.state($0, preferredLanguages: preferredLanguages) }
          ?? WidgetFormatter.measurement(value, format: WidgetFormat(), locale: locale)
        let number = stateWord(value) != nil ? word : WidgetFormatter.bareNumber(value, format: WidgetFormat(), locale: locale)
        return WidgetRow(caption: binding.caption, headline: word, number: number)
      }
      return WidgetContent(
        rows: rows, isSnapshot: false, title: design.name, headline: rows.first?.headline ?? WidgetFormatter.dash,
        number: rows.first?.number ?? WidgetFormatter.dash, unit: nil, fraction: nil, iconKey: iconKey, role: .primary,
        lit: false, isGauge: false, unsupported: false)
    case .deviceState:
      let word: String
      if let state { word = WidgetText.state(state, preferredLanguages: preferredLanguages) }
      else { word = WidgetFormatter.measurement(primary, format: design.format, locale: locale) }
      return WidgetContent(
        rows: [], isSnapshot: false, title: design.name, headline: word, number: word, unit: nil, fraction: nil, iconKey: iconKey, role: role,
        lit: lit, isGauge: false, unsupported: false)
    case .value, .gauge:
      let gauge = design.template == .gauge
      return WidgetContent(
        rows: [], isSnapshot: false, title: design.name, headline: WidgetFormatter.measurement(primary, format: design.format, locale: locale),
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
