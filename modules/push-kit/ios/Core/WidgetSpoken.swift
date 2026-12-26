import Foundation

// What a screen reader says of the parts of a widget that show more than they write (planning#1628): a gauge is a shape, an arrow
// stands for a sign, and a range too long for a face is not drawn. Said from the source, so it never depends on what fitted.

/// The words of one element: what it is, and what it reads. `value` is empty when the label says it all.
public struct DrawSpoken: Equatable, Sendable {
  public let label: String
  public let value: String

  public init(label: String, value: String) {
    self.label = label
    self.value = value
  }
}

extension WidgetInterpreter {
  enum RangeSide { case low, high }

  /// The name of a source: its own label, else the design's.
  func spokenName(_ source: WidgetSource) -> String { source.label.flatMap { $0.isEmpty ? nil : $0 } ?? design.name }

  /// The name, then the value with its unit and the range.
  func spoken(_ source: WidgetSource, _ value: WidgetValue) -> DrawSpoken {
    DrawSpoken(label: spokenName(source), value: [spokenValue(source, value), spokenRange(source, value)].compactMap { $0 }.joined(separator: ", "))
  }

  /// "Minimum 5°C, maximum 20°C" with the ends' own decimals; an end with no answer is not named, and nil when neither has one.
  func spokenRange(_ source: WidgetSource, _ value: WidgetValue) -> String? {
    let ends = [
      rangeEnd(source.range?.min, source, value, unit: true).map { spokenEnd(.low, $0) },
      rangeEnd(source.range?.max, source, value, unit: true).map { spokenEnd(.high, $0) },
    ].compactMap { $0 }
    return ends.isEmpty ? nil : ends.joined(separator: ", ")
  }

  func spokenEnd(_ side: RangeSide, _ text: String) -> String {
    switch side {
    case .low: return WidgetText.spokenMinimum(text, preferredLanguages: languages)
    case .high: return WidgetText.spokenMaximum(text, preferredLanguages: languages)
    }
  }

  /// A row that is an icon and one end of a range (`<key>.min`, `<key>.max`): the icon is what says which end it is.
  func spokenEndRow(_ children: [WidgetNode]) -> String? {
    guard children.count == 2, case .icon = children[0], let bind = children[1].textBind else { return nil }
    let parts = bind.split(separator: ".").map(String.init)
    guard parts.count == 2, let source = design.source(parts[0]), let value = data.values[parts[0]] else { return nil }
    switch parts[1] {
    case "min", "minText": return rangeEnd(source.range?.min, source, value, unit: true).map { spokenEnd(.low, $0) }
    case "max", "maxText": return rangeEnd(source.range?.max, source, value, unit: true).map { spokenEnd(.high, $0) }
    default: return nil
    }
  }

  /// What a number (`<key>.number`) and its unit (`<key>.unit`) say when they are written apart, or the unit not at all: the
  /// number says both, the unit nothing. Nil for any other text, a state's word, a missing value and a value with no unit.
  func spokenPart(_ bind: String) -> String? {
    let parts = bind.split(separator: ".").map(String.init)
    guard parts.count == 2, let source = design.source(parts[0]), let value = data.values[parts[0]], value.number != nil,
      shownUnit(source, value)?.isEmpty == false
    else { return nil }
    switch parts[1] {
    case "number": return spokenValue(source, value)
    case "unit": return ""
    default: return nil
    }
  }

  private func spokenValue(_ source: WidgetSource, _ value: WidgetValue) -> String {
    if case .text(let text)? = field("\(source.key).text", item: nil) { return text }
    return WidgetFormatter.dash
  }
}
