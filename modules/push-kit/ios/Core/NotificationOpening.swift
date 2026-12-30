import Foundation

/// What an opened notification shows first, as chosen in the rule or the destination (planning#1715). The hub sends no value
/// for "as now", and the push only names what it carries.
public enum OpensOn: String, Equatable {
  /// The live view, the primary's when there are two.
  case live
  /// The event's clip, or its GIF.
  case clip
  /// The review picture with its tools.
  case debug

  /// nil for a value this build does not know, which opens as today.
  static func of(_ raw: Any?) -> OpensOn? { (raw as? String).flatMap(OpensOn.init(rawValue:)) }

  public static func userInfoValue(for payload: PushPayload) -> String? { payload.opensOn?.rawValue }

  public init?(userInfo: [AnyHashable: Any]) {
    guard let choice = OpensOn.of(userInfo[PushKitUserInfo.opensOn]) else { return nil }
    self = choice
  }
}

/// The opening of one notification: the tile the pane starts on and, when that tile was chosen, the way back to today's one
/// if it cannot be shown. A tap ends it: from then on the pane is the person's.
public struct NotificationOpening: Equatable {
  /// The tile the pane starts on; nil when the push has none.
  public let first: String?
  /// The chosen tile while it may still fail; nil when the notification opens as today, after a tap, and after the way back.
  public private(set) var onTrial: String?
  /// The person tapped a tile: nothing that arrives later takes the pane from them.
  public private(set) var picked = false

  public init(_ choice: OpensOn?, in model: MediaTileModel) {
    let chosen = choice.flatMap { model.tileID(opening: $0) }
    first = chosen ?? model.defaultID
    onTrial = chosen
  }

  public mutating func tapped() {
    onTrial = nil
    picked = true
  }

  /// `tile` could not be shown. The tile to go to, once, or nil when the failure stays where it is.
  public mutating func failed(_ tile: String, in model: MediaTileModel, review: ReviewPhase) -> String? {
    guard onTrial == tile else { return nil }
    onTrial = nil
    let today = model.openingID(review: review)
    return today == tile ? nil : today
  }
}
