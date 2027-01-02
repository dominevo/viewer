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

  // MARK: a text that only says the content again (planning#1607)

  /// True when the hub made the text out of a content this push can really name.
  public static func bodyRepeats(in payload: PushPayload) -> Bool { payload.bodyRepeatsContent && payload.contentPath != nil }

  public static func bodyRepeats(fromUserInfo userInfo: [AnyHashable: Any]) -> Bool {
    (userInfo[PushKitUserInfo.bodyRepeatsContent] as? Bool) == true && path(fromUserInfo: userInfo) != nil
  }

  /// The opened notification leaves such a text out only while the area is on screen. A content that is still being read,
  /// that failed or that was cleared has no height, and the text is there.
  public static func leavesBodyOut(repeats: Bool, areaHeight: Double) -> Bool { repeats && areaHeight > 0 }

  // MARK: the header line of the opened notification (planning#1818)

  /// What the opened header says under the title. A content's `summary` is the hub's own line for the opened
  /// notification and stands in place of the text, which the closed notification keeps; without one the text is there
  /// unless the area on screen already says it (`leftOut`).
  public static func openedText(body: String, summary: String?, leftOut: Bool) -> String {
    if let summary { return summary }
    return leftOut ? "" : body
  }
}
