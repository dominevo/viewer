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
  /// The live pictures of a camera, for a player that draws them itself.
  case watch(WatchAsk)
  /// The newest picture taken whole, and the picture time that waits here.
  case ack(stream: Int, seq: Int, bufferMs: Int)
  case setProfile(stream: Int, profile: PictureQuality)
  /// More answers of the device about exact codec strings, for a stream that is open.
  case accept(stream: Int, answers: CodecAnswers)
  case setAudio(stream: Int, isOn: Bool)
  case keyframe(stream: Int)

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
    case .watch(let ask):
      return #"{"t":"open","stream":\#(ask.stream),"camera":\#(ask.camera),"start":{"kind":"live","intent":"\#(ask.intent.rawValue)"},"#
        + #""profile":"\#(ask.profile.rawValue)","accept":\#(Self.accept(ask.answers)),"audio":\#(ask.wantsSound),"talk":false,"pictures":true}"#
    case .ack(let stream, let seq, let bufferMs): return #"{"t":"ack","stream":\#(stream),"seq":\#(seq),"bufferMs":\#(bufferMs)}"#
    case .setProfile(let stream, let profile): return #"{"t":"setProfile","stream":\#(stream),"profile":"\#(profile.rawValue)"}"#
    case .accept(let stream, let answers):
      return #"{"t":"accept","stream":\#(stream),"yes":\#(Self.list(answers.yes)),"no":\#(Self.list(answers.no))}"#
    case .setAudio(let stream, let isOn): return #"{"t":"setAudio","stream":\#(stream),"on":\#(isOn)}"#
    case .keyframe(let stream): return #"{"t":"keyframe","stream":\#(stream)}"#
    }
  }

  private static func accept(_ answers: CodecAnswers) -> String {
    #"{"yes":\#(list(answers.yes)),"no":\#(list(answers.no))}"#
  }

  /// At most the 32 the hub takes, the newest ones.
  private static func list(_ words: [String]) -> String { "[" + words.suffix(32).map(quoted).joined(separator: ",") + "]" }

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

public enum PictureQuality: String, CaseIterable, Equatable, Sendable {
  case auto, high, mid, low
}

/// `play`: a person asked, a sleeping camera may be woken. `glance`: anything else, a reopen too.
public enum WatchIntent: String, Equatable, Sendable {
  case play, glance
}

/// What the device's decoder said about exact codec strings. One in neither list was never asked.
public struct CodecAnswers: Equatable, Sendable {
  public var yes: [String]
  public var no: [String]

  public init(yes: [String] = [], no: [String] = []) {
    self.yes = yes
    self.no = no
  }
}

public struct WatchAsk: Equatable, Sendable {
  public let stream: Int
  public let camera: Int
  public let intent: WatchIntent
  public let profile: PictureQuality
  public let answers: CodecAnswers
  public let wantsSound: Bool

  public init(stream: Int, camera: Int, intent: WatchIntent, profile: PictureQuality, answers: CodecAnswers, wantsSound: Bool) {
    self.stream = stream
    self.camera = camera
    self.intent = intent
    self.profile = profile
    self.answers = answers
    self.wantsSound = wantsSound
  }
}
