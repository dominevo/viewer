import Foundation

/// The notification a content extension is showing. While it is on screen iOS
/// calls the extension again for every new notification of the same thread; the
/// first one stays — its buttons, its media and its actions — and a later one
/// never replaces it, or a button tapped on what the operator is reading would
/// act on something newer.
public struct NotificationPin {
  public enum Decision: Equatable {
    /// The first notification: draw it and pin it.
    case show
    /// The pinned notification again (a refresh of the same request): redraw.
    case refresh
    /// A different notification arrived while this one is shown: keep what is on screen.
    case ignoreNewer
  }

  public private(set) var identifier: String?
  public private(set) var userInfo: [AnyHashable: Any] = [:]

  public init() {}

  public var isPinned: Bool { identifier != nil }

  public mutating func offer(identifier: String, userInfo: [AnyHashable: Any]) -> Decision {
    guard let pinned = self.identifier else {
      self.identifier = identifier
      self.userInfo = userInfo
      return .show
    }
    guard pinned == identifier else { return .ignoreNewer }
    // The same request again carries its current content (an update in place).
    self.userInfo = userInfo
    return .refresh
  }

  /// What an action runs from: the pinned notification when there is one, else
  /// the response's own (a response that arrives before any draw).
  public func actionSource(
    responseIdentifier: String, responseUserInfo: [AnyHashable: Any]
  ) -> (identifier: String, userInfo: [AnyHashable: Any]) {
    guard let pinned = identifier else { return (responseIdentifier, responseUserInfo) }
    return (pinned, userInfo)
  }
}
