import Foundation

/// A CONTROLS_GRANT attachment (`controls/<dlv>#<v>`): the hub path `controls/<dlv>` the phone GETs, with its device credential, for the
/// camera's linked-device chips (`ControlsPreview`). It is a reference, never media: it takes no attachment slot and
/// downloads nothing. There is no pass: a run is a POST to `cameraControls.run` with the same credential.
public enum ControlsGrant {
  /// The media type of the attachment; its value is the relative hub path.
  public static let mediaType = "CONTROLS_GRANT"
  /// `controls/<dlv>`: the only shape a controls reference has.
  public static func segments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count == 2, parts[0] == "controls", HubRoute.isDeliveryRef(parts[1])
    else { return nil }
    return parts
  }

  /// A version is a short base64url word: anything else reads as unknown.
  public static let maxVersionLength = 32

  public static func isVersion(_ text: String) -> Bool {
    (1...maxVersionLength).contains(text.count)
      && text.unicodeScalars.allSatisfy { $0.isASCII && ($0.properties.isAlphabetic || ("0"..."9").contains($0) || $0 == "_" || $0 == "-") }
  }

  /// The path and the version of an attachment value or a hand-over value: split on the FIRST `#`; the path is
  /// validated as before, and a missing, empty or malformed version is `nil` (unknown), never a refusal.
  public static func parse(_ value: String) -> (path: String, version: String?)? {
    let pieces = value.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
    guard let path = pieces.first, segments(of: path) != nil else { return nil }
    let version = pieces.count > 1 && isVersion(pieces[1]) ? pieces[1] : nil
    return (path, version)
  }
}

extension PushPayload {
  private var controlsGrant: (path: String, version: String?)? {
    attachments.lazy
      .filter { $0.mediaType == ControlsGrant.mediaType }
      .compactMap { ControlsGrant.parse($0.value) }.first
  }

  /// The first well-formed CONTROLS_GRANT path, bare (no version).
  public var controlsGrantPath: String? { controlsGrant?.path }

  /// The list version the push carries for that path; nil when unknown.
  public var controlsGrantVersion: String? { controlsGrant?.version }
}

/// The hand-over of the controls reference between the two extensions, like `LiveHandOver`.
public enum ControlsHandOver {
  /// `path` or `path#version`: the version rides along only when the push carried a valid one.
  public static func userInfoValue(for payload: PushPayload) -> String? {
    payload.controlsGrantPath.map { path in payload.controlsGrantVersion.map { "\(path)#\($0)" } ?? path }
  }

  private static func grant(fromUserInfo userInfo: [AnyHashable: Any]) -> (path: String, version: String?)? {
    (userInfo[PushKitUserInfo.controlsGrantPath] as? String).flatMap(ControlsGrant.parse)
  }

  public static func path(fromUserInfo userInfo: [AnyHashable: Any]) -> String? { grant(fromUserInfo: userInfo)?.path }

  public static func version(fromUserInfo userInfo: [AnyHashable: Any]) -> String? { grant(fromUserInfo: userInfo)?.version }
}
