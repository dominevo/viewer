import Foundation

// A system widget, resolved (planning#1667): what `SystemWidgetView` paints and nothing it has to decide. The phone and the watch
// draw the same values. Inks are roles of the generated palette, icons are keys of the generated catalog.

public struct SystemRun: Equatable, Sendable {
  public let text: String
  public let ink: DrawInk
  public let strong: Bool

  public init(_ text: String, _ ink: DrawInk = .muted, strong: Bool = false) {
    self.text = text
    self.ink = ink
    self.strong = strong
  }
}

public struct SystemHeader: Equatable, Sendable {
  public let icon: String
  public let ink: DrawInk
  public let title: String
  /// Small text at the far edge: how many answer, when it was checked, what is not known.
  public let note: String?
  /// The figure at the far edge.
  public let total: SystemRun?
}

public struct SystemFooter: Equatable, Sendable {
  public let note: String?
  public let pages: SystemPages?
}

/// The arrow of a widget with more rows than fit.
public struct SystemPages: Equatable, Sendable {
  /// From 0.
  public let page: Int
  public let count: Int
  /// "1 of 3".
  public let label: String
  /// What the arrow says to a screen reader.
  public let spoken: String
}

/// What a tapped row opens.
public enum SystemLink: Equatable, Sendable {
  case device(Int)
  case camera(Int)
}

/// One row: a device, a consumable or a camera.
public struct SystemLine: Equatable, Sendable {
  public let dot: DrawInk?
  public let name: String
  /// The room, where there is space for it.
  public let note: String?
  public let value: SystemRun
  public let link: SystemLink?
}

public struct SystemLines: Equatable, Sendable {
  public let lines: [SystemLine]
  public let plan: SystemPlan
}

public struct SystemSection: Equatable, Sendable {
  public let header: SystemHeader
  public let lines: [SystemLine]
}

/// A figure with its icon; `label` is drawn where there is room, and always said.
public struct SystemTile: Equatable, Sendable {
  public let icon: String
  public let value: SystemRun
  public let label: String
  /// Which ones, in the large widget.
  public let detail: String
}

public struct SystemBar: Equatable, Sendable {
  /// 0...1; nil draws the empty track.
  public let fraction: Double?
  public let ink: DrawInk
}

public struct SystemNodeLine: Equatable, Sendable {
  public struct Load: Equatable, Sendable {
    public let label: String
    public let bar: SystemBar
    public let value: String
  }

  public let dot: DrawInk
  public let name: String
  public let loads: [Load]
  /// What an unreachable node says in place of its bars.
  public let down: SystemRun?
}

public struct SystemFact: Equatable, Sendable {
  public let label: String
  public let value: String
}

public struct SystemStorageLine: Equatable, Sendable {
  public let name: String
  public let value: String
  public let bar: SystemBar
}

/// The small cluster and recordings widgets: "3/4" and what it means.
public struct SystemFigure: Equatable, Sendable {
  public let value: SystemRun
  public let total: String
  public let caption: String
  /// Sentences of runs: "**Garage node** off for 40 min".
  public let detail: [SystemRun]
  public let bar: SystemBar?
}

public enum SystemBody: Equatable, Sendable {
  /// No rows and no numbers: all well, or why there is nothing to show.
  case sentence(String, DrawInk)
  case lines(SystemLines)
  case sections([SystemSection])
  case tiles([SystemTile], columns: Int, labels: Bool)
  case details([SystemTile])
  case figure(SystemFigure)
  case nodes([SystemNodeLine], plan: SystemPlan, facts: [SystemFact])
  /// `bar`: one bar beside the footer's note (medium); `storages`: one line and one bar each (large).
  case cameras(SystemLines, bar: SystemBar?, storages: [SystemStorageLine])
  /// Lock Screen and watch.
  case circle(icon: String?, value: SystemRun)
  /// The title and up to two lines under it.
  case rectangle(title: SystemRun, lines: [String])
  case inline(String)
}

public struct SystemFace: Equatable, Sendable {
  public let header: SystemHeader
  public let body: SystemBody
  public let footer: SystemFooter?
  /// The numbers are of an old answer.
  public let old: Bool
  /// What a circle or a corner has no room to write of its figure (not everything was read, which storage is full): a screen
  /// reader says it, and the corner writes it along the bezel.
  public var aside: String? = nil

  /// What a screen reader says for a circle after its name.
  public var spokenValue: String {
    guard case .circle(_, let value) = body else { return "" }
    return [value.text, aside, header.note].compactMap { $0 }.joined(separator: ", ")
  }
}
