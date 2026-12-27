import Foundation

/// The reference to a notification's review set (`review/<dlv>`), sealed in the push as `review`. Like the controls
/// reference it is a path the phone GETs with its device credential: it takes no attachment slot and downloads nothing.
/// The answer is a POST to the same path; the frame is `review/<dlv>/frame`. A notification that has only a count to ask about
/// (planning#1650) seals the same reference as `reviewCount` instead, which an app that cannot ask it ignores.
public enum ReviewGrant {
  /// `review/<dlv>`: the only shape the reference has.
  public static func segments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count == 2, parts[0] == "review", HubRoute.isDeliveryRef(parts[1])
    else { return nil }
    return parts
  }

  /// `review/<dlv>/frame`: the clean frame the boxes are drawn over.
  public static func frameSegments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count == 3, parts[0] == "review", parts[2] == "frame",
      HubRoute.isDeliveryRef(parts[1])
    else { return nil }
    return parts
  }

  /// The frame path of a set the hub named, accepted only when it belongs to THIS delivery's reference.
  public static func isFrame(_ framePath: String, of path: String) -> Bool {
    guard let frame = frameSegments(of: framePath), let reference = segments(of: path) else { return false }
    return frame[1] == reference[1]
  }
}

extension PushPayload {
  /// The sealed `review` (or `reviewCount`) reference when it is well formed; nil when absent or malformed.
  public var reviewPath: String? { reviewValue.flatMap { ReviewGrant.segments(of: $0) != nil ? $0 : nil } }

  /// True when a value was sent but is not a `review/<dlv>` path: the service extension logs it.
  public var reviewIsMalformed: Bool { reviewValue != nil && reviewPath == nil }
}

/// The hand-over of the review reference between the two extensions, like `ControlsHandOver`.
public enum ReviewHandOver {
  public static func userInfoValue(for payload: PushPayload) -> String? { payload.reviewPath }

  public static func path(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
    (userInfo[PushKitUserInfo.reviewPath] as? String).flatMap { ReviewGrant.segments(of: $0) != nil ? $0 : nil }
  }
}
