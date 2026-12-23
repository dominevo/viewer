import Foundation

/// The sealed `content` reference of a push (`content/<dlv>`, planning#1502): a path the content extension GETs with the
/// device credential, like `review/<dlv>`. It takes no attachment slot and downloads nothing here.
extension PushPayload {
  /// The sealed `content` reference when it is well formed; nil when absent or malformed.
  public var contentPath: String? { contentValue.flatMap { NotificationContentClient.segments(of: $0) != nil ? $0 : nil } }

  /// True when a value was sent but is not a `content/<dlv>` path: the service extension logs it.
  public var contentIsMalformed: Bool { contentValue != nil && contentPath == nil }
}

/// The hand-over of the content reference between the two extensions, like `ReviewHandOver`.
public enum ContentHandOver {
  public static func userInfoValue(for payload: PushPayload) -> String? { payload.contentPath }

  public static func path(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
    (userInfo[PushKitUserInfo.contentPath] as? String).flatMap { NotificationContentClient.segments(of: $0) != nil ? $0 : nil }
  }
}
