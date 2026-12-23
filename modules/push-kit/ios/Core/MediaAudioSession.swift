import Foundation

/// Which AVAudioSession state the content extension's media pane wants, decided apart from AVFoundation so it is
/// testable. Sound is never started by the pane itself: it is requested by a tap (an audio file's play button, the
/// live page's speaker button), and a pane that is silent holds no session, so the user's music is never interrupted.
public enum MediaAudioSession {
  public enum Plan: Equatable {
    /// The pane keeps the default session (a still, a GIF, a muted clip).
    case none
    /// `.playback` (plays with the ring switch on) ducking the user's music instead of stopping it.
    case playback
    /// `.playAndRecord` (speaker by default, Bluetooth allowed) while the live page's talk-back owns the microphone.
    case playAndRecord
    /// Release the session and notify the others so their audio comes back.
    case release
    /// `.playback` mixing with the others: a platform player runs MUTED in the live pane (planning#1359). A player
    /// activates the session by playing, so the category must already be one that interrupts nobody; and going
    /// back to it from `playback` is how the others' audio returns while the player keeps running.
    case mixing
  }

  /// `audible`: the user asked for sound now (a play tap, an unmuted page). Only audio files and the live page speak;
  /// a video clip is a muted autoplay in the extension and keeps the default session.
  ///
  /// `talking`: the live page is sending the user's voice (planning#1298). Only a live view talks; while it does the
  /// session records whether or not the page is also unmuted, and goes back to `audible` / released when it stops.
  ///
  /// `player`: the live pane is a platform player, not the page. It never talks, and while it is silent the plan is
  /// `mixing` instead of `release`: deactivating a session under a running player stops its picture.
  public static func plan(
    kind: AttachmentPolicy.MediaKind?, audible: Bool, talking: Bool = false, player: Bool = false
  ) -> Plan {
    switch kind {
    case .live? where player: return audible ? .playback : .mixing
    case .live?: return talking ? .playAndRecord : (audible ? .playback : .release)
    case .audio?: return audible ? .playback : .release
    default: return .none
    }
  }
}

extension MediaAudioSession {
  /// Whether the pane must touch the session to reach `plan`. `applied` is the last plan that took, `.none` when none did;
  /// `maybeActive` is true from the moment an activation was ATTEMPTED until a release took: a failed activation can
  /// leave the session active, so the release that follows must still deactivate it.
  public static func needsApply(plan: Plan, applied: Plan, maybeActive: Bool) -> Bool {
    switch plan {
    case .none: return false
    case .release: return maybeActive
    case .playback, .playAndRecord, .mixing: return plan != applied
    }
  }

  /// What going back to `mixing` does about a session this pane had activated to be heard.
  public enum Unduck: Equatable {
    /// Nothing was activated here: setting the category is all.
    case nothing
    /// Deactivate so the others come back, then let the player reactivate it as a mixing session.
    case deactivate
  }

  public static func unduck(applied: Plan) -> Unduck { applied == .playback ? .deactivate : .nothing }

  /// What a deactivation under a running player answered. `busy` is the system saying audio is still running: the
  /// session may have stayed active, so it is activated again under the mixing category (which ducks nobody), and
  /// the player is resumed should the system have stopped it. Any other error is a failure.
  public enum Deactivation: Equatable { case done, busy, failed }

  /// `AVAudioSession.ErrorCode.isBusy` ('!act'), spelled here so the decision is testable without AVFoundation.
  public static let busyCode = 560_030_580

  public static func deactivation(errorCode: Int?) -> Deactivation {
    guard let errorCode else { return .done }
    return errorCode == busyCode ? .busy : .failed
  }

}

/// The page's speaker-button message to the extension (`webkit.messageHandlers.<name>`): the extension is the only
/// host a notification live page has, so it applies the toggle and pushes the audio set back, as an app host would.
public enum LiveAudioMessage {
  public static let handlerName = "dominevoLiveAudio"

  /// `nil` for anything that is not `{ deviceId: <non-negative integer>, muted: <boolean> }`. A JSON boolean and a
  /// number bridge to the same `NSNumber`, so each is told apart by its CoreFoundation type, never by a cast.
  /// A page number may reach the extension as a double (`7.0`) whatever the page wrote, so a float with no
  /// fractional part is the integer it says; `7.5` is still refused.
  public static func parse(_ body: Any) -> (deviceId: Int, muted: Bool)? {
    guard let dict = body as? [String: Any],
      let id = dict["deviceId"] as? NSNumber, !isBoolean(id), isWhole(id), id.intValue >= 0,
      let flag = dict["muted"] as? NSNumber, isBoolean(flag)
    else { return nil }
    return (id.intValue, flag.boolValue)
  }

  private static func isWhole(_ n: NSNumber) -> Bool {
    !CFNumberIsFloatType(n) || (n.doubleValue.isFinite && n.doubleValue == n.doubleValue.rounded())
  }

  /// What the log says about a body that did not parse: its shape, never its values.
  public static func describe(_ body: Any) -> String {
    guard let dict = body as? [String: Any] else { return "body is \(type(of: body)), not an object" }
    return dict.keys.sorted().map { key in "\(key):\(type(of: dict[key] as Any))" }.joined(separator: ",")
  }

  private static func isBoolean(_ n: NSNumber) -> Bool { CFGetTypeID(n) == CFBooleanGetTypeID() }

  /// The call that replaces the page's audio set: only this camera while sound is on.
  public static func setAudioOnScript(deviceId: Int, muted: Bool) -> String {
    "window.__dominevoGrid && window.__dominevoGrid.setAudioOn(\(muted ? "[]" : "[\(deviceId)]"))"
  }
}

/// The page's talk-back message to the extension: `{ deviceId: <non-negative integer>, talking: <boolean> }`, posted when
/// the microphone session starts and when it ends, so the extension switches its audio session only while a voice is sent.
public enum LiveTalkMessage {
  public static let handlerName = "dominevoLiveTalk"

  public static func parse(_ body: Any) -> (deviceId: Int, talking: Bool)? {
    guard let dict = body as? [String: Any],
      let id = dict["deviceId"] as? NSNumber, CFGetTypeID(id) != CFBooleanGetTypeID(),
      !CFNumberIsFloatType(id) || (id.doubleValue.isFinite && id.doubleValue == id.doubleValue.rounded()),
      id.intValue >= 0,
      let flag = dict["talking"] as? NSNumber, CFGetTypeID(flag) == CFBooleanGetTypeID()
    else { return nil }
    return (id.intValue, flag.boolValue)
  }
}

/// What the live page may capture. Watch-only is the default; the one exception is the microphone, for the page's
/// own origin, because the hub grants talk-back only to a token whose camera has two-way audio and whose user may
/// intercom. A camera, or a camera together with the microphone, is never granted.
public enum MediaCapturePolicy {
  public enum Kind: Equatable { case microphone, camera, cameraAndMicrophone }
  public enum Decision: Equatable { case grant, deny }

  public static func decide(kind: Kind, fromLiveOrigin: Bool) -> Decision {
    kind == .microphone && fromLiveOrigin ? .grant : .deny
  }
}
