import Foundation

/// A CONTROLS_GRANT attachment: the hub path `controls/<dlv>` the phone GETs, with its device credential, for the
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
}

extension PushPayload {
  /// The first well-formed CONTROLS_GRANT path.
  public var controlsGrantPath: String? {
    attachments.lazy
      .filter { $0.mediaType == ControlsGrant.mediaType }
      .first { ControlsGrant.segments(of: $0.value) != nil }?.value
  }
}

/// The hand-over of the controls reference between the two extensions, like `LiveHandOver`.
public enum ControlsHandOver {
  public static func userInfoValue(for payload: PushPayload) -> String? { payload.controlsGrantPath }

  public static func path(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
    (userInfo[PushKitUserInfo.controlsGrantPath] as? String).flatMap { ControlsGrant.segments(of: $0) == nil ? nil : $0 }
  }
}
