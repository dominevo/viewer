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
    /// Release the session and notify the others so their audio comes back.
    case release
  }

  /// `audible`: the user asked for sound now (a play tap, an unmuted page). Only audio files and the live page speak;
  /// a video clip is a muted autoplay in the extension and keeps the default session.
  public static func plan(kind: AttachmentPolicy.MediaKind?, audible: Bool) -> Plan {
    switch kind {
    case .audio?, .live?: return audible ? .playback : .release
    default: return .none
    }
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
