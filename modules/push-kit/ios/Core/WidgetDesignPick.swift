import Foundation

/// What the App Group design file held when the widget read it.
public enum WidgetDesignRead: Equatable, Sendable {
  /// The app never wrote it (or it cannot be read at all).
  case noFile
  /// A file this build cannot decode.
  case unreadable
  /// The app wrote a list with no design in it.
  case empty(WidgetDesignList)
  case designs(WidgetDesignList)

  public var list: WidgetDesignList? {
    switch self {
    case .empty(let list), .designs(let list): return list
    case .noFile, .unreadable: return nil
    }
  }
}

/// How a design widget entry came to have a design, or why it has none. `reason` is the one log word per outcome.
public enum WidgetDesignPick: Equatable, Sendable {
  case picked(WidgetDesign)
  /// The extension has no App Group container to read.
  case noAppGroup
  case noFile
  case unreadable
  /// The app wrote a list with no design: the operator has none to pick.
  case noDesigns
  /// Designs exist and none is chosen in the widget's settings.
  case notPicked
  /// The chosen design is no longer in the list.
  case gone
  /// The chosen design is made for another slot than the one it was put in.
  case otherSlot

  public var reason: String {
    switch self {
    case .picked: return "picked"
    case .noAppGroup: return "no-app-group"
    case .noFile: return "no-file"
    case .unreadable: return "unreadable"
    case .noDesigns: return "no-designs"
    case .notPicked: return "not-picked"
    case .gone: return "design-gone"
    case .otherSlot: return "other-slot"
    }
  }

  /// Nothing to pick from: the empty state says to create one in the app instead of to choose one.
  public var asksToCreate: Bool {
    switch self {
    case .noAppGroup, .noFile, .unreadable, .noDesigns: return true
    case .picked, .notPicked, .gone, .otherSlot: return false
    }
  }

  /// `read`: nil when the extension has no App Group container.
  public static func resolve(read: WidgetDesignRead?, pickedId: String?) -> WidgetDesignPick {
    guard let read else { return .noAppGroup }
    switch read {
    case .noFile: return .noFile
    case .unreadable: return .unreadable
    case .empty: return .noDesigns
    case .designs(let list):
      guard let pickedId else { return .notPicked }
      guard let design = list.designs.first(where: { $0.id == pickedId }) else { return .gone }
      return .picked(design)
    }
  }
}
