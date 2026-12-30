import Foundation

/// What a call says as text. The hub calls every client a page.
public enum PageMessage: Equatable, Sendable {
  case hello
  case ping(id: Int)
  /// The live sound of a camera, without its pictures.
  case open(stream: Int, camera: Int)
  case talkStart(stream: Int, session: Secret)
  case talkStop(stream: Int)
  case close(stream: Int)
  case bye(reason: String)

  public var text: String {
    switch self {
    case .hello: return #"{"t":"hello","caps":[]}"#
    case .ping(let id): return #"{"t":"ping","id":\#(id)}"#
    case .open(let stream, let camera):
      return #"{"t":"open","stream":\#(stream),"camera":\#(camera),"start":{"kind":"live","intent":"play"},"#
        + #""profile":"low","accept":{"yes":[],"no":[]},"audio":true,"talk":true,"pictures":false}"#
    case .talkStart(let stream, let session):
      return #"{"t":"talk.start","stream":\#(stream),"talkSid":\#(Self.quoted(session.exposed))}"#
    case .talkStop(let stream): return #"{"t":"talk.stop","stream":\#(stream)}"#
    case .close(let stream): return #"{"t":"close","stream":\#(stream)}"#
    case .bye(let reason): return #"{"t":"bye","reason":\#(Self.quoted(reason))}"#
    }
  }

  private static func quoted(_ text: String) -> String {
    var quoted = "\""
    for scalar in text.unicodeScalars {
      switch scalar {
      case "\"", "\\": quoted += "\\\(scalar)"
      case _ where scalar.value < 0x20: quoted += String(format: "\\u%04x", scalar.value)
      default: quoted.unicodeScalars.append(scalar)
      }
    }
    return quoted + "\""
  }
}
