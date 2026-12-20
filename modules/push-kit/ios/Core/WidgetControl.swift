import Foundation

// The control strip of a device row (planning#1399, devices widgets): what the `controls` leaf draws. The data side
// (`WidgetControl`) is what an item carries; the draw side (`DrawControl`) is the same with the icon resolved and the
// selected chip marked, so the one SwiftUI host only paints.

/// One button of a strip, a stepper side or a chip. `icon` is a catalog key, `label` the text; a chip has a label.
public struct WidgetControlButton: Equatable, Sendable {
  public let id: String
  public let icon: String?
  public let label: String?
  /// What a tap runs; nil draws the button inert.
  public let command: WidgetCommand?

  public init(id: String, icon: String?, label: String?, command: WidgetCommand?) {
    self.id = id
    self.icon = icon
    self.label = label
    self.command = command
  }
}

public enum WidgetControl: Equatable, Sendable {
  /// One segmented row of buttons (a cover's up / stop / down, a switch's Off / On).
  case buttons([WidgetControlButton])
  /// `minus`, the value as the hub formats it, `plus`.
  case stepper(minus: WidgetControlButton, value: String, plus: WidgetControlButton)
  /// Content-sized chips; the one whose id is `selected` is filled with the tone.
  case chips([WidgetControlButton], selected: String?)
}

public struct DrawControlButton: Equatable, Sendable {
  public let id: String
  /// A catalog key that exists in the generated catalog, or nil.
  public let icon: String?
  public let label: String?
  public let command: WidgetCommand?
  public let selected: Bool
}

public enum DrawControl: Equatable, Sendable {
  case buttons([DrawControlButton])
  case stepper(minus: DrawControlButton, value: String, plus: DrawControlButton)
  case chips([DrawControlButton])
}
