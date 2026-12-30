import Foundation

/// What the hub says as text, as far as a call listens. A field that is not used here is not looked at.
public enum HubMessage: Equatable, Sendable {
  case welcome(streams: Int, features: Set<HubFeature>)
  case pong(id: Int)
  case bye(reason: String)
  case opened(stream: Int, hasSound: Bool, canTalk: Bool)
  case refused(stream: Int, command: String, reason: String, retryAfterS: Int?)
  case state(stream: Int, word: String)
  /// `fallback`: the hub says the client should look for another way, `false` that the same one may work again.
  case ended(stream: Int, reason: String, fallback: Bool?)
  case audio(stream: Int, isOn: Bool, reason: String?)
  case talk(stream: Int, word: TalkWord)
}

public enum TalkWord: Equatable, Sendable {
  case started
  case refused(reason: String)
  /// The newest frame the hub has read.
  case heard(seq: Int)
  case ended(reason: String)
}

public enum HubFeature: String, CaseIterable, Sendable {
  case sound
  case talk
  /// A stream without pictures. A hub that does not say it would send a video nobody looks at.
  case soundOnly = "sound-only"
}

public enum TextRefusal: String, Error, Equatable, Sendable {
  case tooLarge = "too-large"
  case notJson = "not-json"
  /// Skip it: a later version sent it, or it is not for a call.
  case unknownMessage = "unknown-message"
  case invalid
}

extension HubMessage {
  /// Reads one message. A word that is not known becomes `other`: hub and app are released apart, and the message that
  /// carries it must not be lost with it.
  public static func read(_ text: String) -> Result<HubMessage, TextRefusal> {
    guard text.utf16.count <= LiveProtocol.textMaxChars else { return .failure(.tooLarge) }
    guard let data = JsonValue.readable(text), let json = try? JSONDecoder().decode(JsonValue.self, from: data) else {
      return .failure(.notJson)
    }
    guard case .object(let fields) = json, case .text(let name)? = fields["t"], !name.isEmpty else {
      return .failure(.invalid)
    }
    guard let reader = readers[name] else { return .failure(.unknownMessage) }
    guard let message = reader(JsonFields(fields)) else { return .failure(.invalid) }
    return .success(message)
  }

  private typealias Reader = @Sendable (JsonFields) -> HubMessage?

  private static let readers: [String: Reader] = [
    "welcome": { fields in
      guard let streams = fields.object("limits")?.whole("streams", from: 1) else { return nil }
      let words = Set(fields.words("features") ?? [])
      return .welcome(streams: streams, features: Set(HubFeature.allCases.filter { words.contains($0.rawValue) }))
    },
    "pong": { fields in fields.counter("id").map { .pong(id: $0) } },
    "bye": { fields in fields.word("reason", of: Words.bye).map { .bye(reason: $0) } },
    "opened": { fields in
      guard let stream = fields.stream, let audio = fields.flag("audio"), let talk = fields.flag("talk") else { return nil }
      return .opened(stream: stream, hasSound: audio, canTalk: talk)
    },
    "refused": { fields in
      guard let stream = fields.stream, let command = fields.text("command", max: 64),
        let reason = fields.word("reason", of: Words.refusal)
      else { return nil }
      return .refused(stream: stream, command: command, reason: reason, retryAfterS: fields.whole("retryAfterS", from: 1))
    },
    "state": { fields in
      guard let stream = fields.stream, let word = fields.word("state", of: Words.state) else { return nil }
      return .state(stream: stream, word: word)
    },
    "ended": { fields in
      guard let stream = fields.stream, let reason = fields.word("reason", of: Words.ended) else { return nil }
      return .ended(stream: stream, reason: reason, fallback: fields.flag("fallback"))
    },
    "audio": { fields in
      guard let stream = fields.stream, let isOn = fields.flag("on") else { return nil }
      if fields.isNull("reason") { return .audio(stream: stream, isOn: isOn, reason: nil) }
      return fields.word("reason", of: Words.silence).map { .audio(stream: stream, isOn: isOn, reason: $0) }
    },
    "talk.started": { fields in fields.stream.map { .talk(stream: $0, word: .started) } },
    "talk.refused": { fields in
      guard let stream = fields.stream, let reason = fields.word("reason", of: Words.refusal) else { return nil }
      return .talk(stream: stream, word: .refused(reason: reason))
    },
    "talk.ack": { fields in
      guard let stream = fields.stream, let seq = fields.counter("seq") else { return nil }
      return .talk(stream: stream, word: .heard(seq: seq))
    },
    "talk.ended": { fields in
      guard let stream = fields.stream, let reason = fields.word("reason", of: Words.talkEnd) else { return nil }
      return .talk(stream: stream, word: .ended(reason: reason))
    },
  ]
}

/// The words of the protocol, each list with its place.
enum Words {
  static let bye: Set = [
    "normal", "access-changed", "signed-out", "credential-expired", "hub-stopping", "peer-stalled", "protocol-error",
    "ids-used-up",
  ]
  static let refusal: Set = [
    "bad-request", "battery-asleep", "battery-unavailable", "busy", "capacity", "codec-unasked", "codec-unsupported",
    "command-unsupported", "expired", "invalid", "not-found", "producer-failed", "rate-limited", "revoked", "rotated",
    "scope", "session-gone", "source-unavailable", "talk-unsupported",
  ]
  static let state: Set = ["waking", "loading", "converting", "live", "playing", "paused"]
  static let ended: Set = ["closed", "clip-end", "recording-end", "source-lost", "failed"]
  static let silence: Set = ["not-asked", "no-track", "unsupported-codec", "rate", "failed"]
  static let talkEnd: Set = ["stopped", "silence", "time-limit", "session-gone", "access-changed", "failed"]
}
