import LiveCallCore
import LivePictureCore
import LivePictureTrial
import XCTest

/// `vectors/words.json`: every text in it was made from the hub's schema and read by the hub's reader
/// (`scripts/generate-vectors.mjs`). Nothing of a message's shape is written down in these tests.
enum WordVectors {
  private static let file = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("vectors/words.json")

  static func part<T>(_ name: String) throws -> T {
    let all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
    return try XCTUnwrap(all[name] as? T, name)
  }

  /// One spelling for two values that are the same JSON.
  static func spelled(_ value: Any) throws -> String {
    String(decoding: try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .fragmentsAllowed]), as: UTF8.self)
  }

  static func kind(_ text: String) throws -> String {
    let fields = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any])
    return try XCTUnwrap(fields["t"] as? String)
  }

  private static func orNull(_ value: Any?) -> Any { value ?? NSNull() }

  static func described(_ served: ServedPicture) -> [String: Any] {
    [
      "served": orNull(served.served), "codecPath": served.codecPath, "reduced": orNull(served.reduced), "profiles": served.profiles,
      "autoStep": orNull(served.autoStep),
    ]
  }

  /// A word as the vectors write it. No `default`: a new word must be placed here.
  static func described(_ word: PictureWord?) -> Any {
    guard let word else { return NSNull() }
    switch word {
    case .welcome: return ["word": "welcome"]
    case .bye(let reason): return ["word": "bye", "reason": reason]
    case .opened(let stream, let served, let hasSound, let unasked):
      return ["word": "opened", "stream": stream, "served": described(served), "hasSound": hasSound, "unaskedCodec": orNull(unasked)]
    case .profile(let stream, let served, let unasked):
      return ["word": "profile", "stream": stream, "served": described(served), "unaskedCodec": orNull(unasked)]
    case .refused(let stream, let command, let reason, let codec):
      return ["word": "refused", "stream": stream, "command": command, "reason": reason, "codec": orNull(codec)]
    case .state(let stream, let state): return ["word": "state", "stream": stream, "state": state]
    case .run(let stream, let run, let atMs, let rate, let ptsBase):
      return ["word": "run", "stream": stream, "run": run, "atMs": atMs, "rate": rate, "ptsBase": ptsBase]
    case .drop(let stream, let pictures): return ["word": "drop", "stream": stream, "pictures": pictures]
    case .ended(let stream, let reason, let fallback): return ["word": "ended", "stream": stream, "reason": reason, "fallback": fallback]
    case .audio(let stream, let isOn, let reason): return ["word": "audio", "stream": stream, "isOn": isOn, "reason": orNull(reason)]
    }
  }

  /// The message of a sample of the schema, for the kinds a picture says.
  static func message(_ sample: [String: Any]) throws -> PageMessage {
    func whole(_ name: String) throws -> Int { try XCTUnwrap(sample[name] as? Int, name) }
    func answers(_ fields: [String: Any]) throws -> CodecAnswers {
      CodecAnswers(yes: try XCTUnwrap(fields["yes"] as? [String]), no: try XCTUnwrap(fields["no"] as? [String]))
    }
    func quality() throws -> PictureQuality { try XCTUnwrap(PictureQuality(rawValue: try XCTUnwrap(sample["profile"] as? String)), "a quality this side cannot say") }
    switch try XCTUnwrap(sample["t"] as? String) {
    case "hello": return .hello
    case "bye": return .bye(reason: try XCTUnwrap(sample["reason"] as? String))
    case "open":
      let start = try XCTUnwrap(sample["start"] as? [String: Any])
      let intent = try XCTUnwrap(WatchIntent(rawValue: try XCTUnwrap(start["intent"] as? String)), "an intent this side cannot say")
      return .watch(
        WatchAsk(
          stream: try whole("stream"), camera: try whole("camera"), intent: intent, profile: try quality(),
          answers: try answers(try XCTUnwrap(sample["accept"] as? [String: Any])), wantsSound: try XCTUnwrap(sample["audio"] as? Bool)))
    case "close": return .close(stream: try whole("stream"))
    case "ack": return .ack(stream: try whole("stream"), seq: try whole("seq"), bufferMs: try whole("bufferMs"))
    case "setProfile": return .setProfile(stream: try whole("stream"), profile: try quality())
    case "accept": return .accept(stream: try whole("stream"), answers: try answers(sample))
    case "setAudio": return .setAudio(stream: try whole("stream"), isOn: try XCTUnwrap(sample["on"] as? Bool))
    case "keyframe": return .keyframe(stream: try whole("stream"))
    case let other: throw XCTSkip("no message for \(other)")
    }
  }

  /// `true`: a picture says it. No `default`: a new message must be placed here.
  static func isOfAPicture(_ message: PageMessage) -> Bool {
    switch message {
    case .hello, .bye, .watch, .close, .ack, .setProfile, .accept, .setAudio, .keyframe: return true
    case .ping, .open, .talkStart, .talkStop: return false
    }
  }
}

final class WordVectorTests: XCTestCase {
  func testEveryKindOfTextOfAHubIsReadAsItsSchemaMeansIt() throws {
    let texts: [[String: Any]] = try WordVectors.part("hubText")
    let kinds: [String: [String]] = try WordVectors.part("hubKinds")
    var read = Set<String>()
    var unread = Set<String>()
    var unasked = 0
    for entry in texts {
      let text = try XCTUnwrap(entry["text"] as? String)
      let word = PictureWord.read(text)
      XCTAssertEqual(try WordVectors.spelled(WordVectors.described(word)), try WordVectors.spelled(try XCTUnwrap(entry["word"])), text)
      if word == nil { unread.insert(try WordVectors.kind(text)) } else { read.insert(try WordVectors.kind(text)) }
      if case .opened(_, _, _, .some) = word { unasked += 1 }
    }
    // Every kind the hub has is in the file, and a kind is read in at least one of its shapes or in none.
    XCTAssertEqual(read, Set(try XCTUnwrap(kinds["read"])))
    XCTAssertEqual(unread.subtracting(read), Set(try XCTUnwrap(kinds["unread"])))
    XCTAssertGreaterThan(unasked, 0, "no sample names a codec nobody asked about")
  }

  func testEveryMessageOfAPictureIsWrittenAsTheSchemaOfTheHubHasIt() throws {
    let samples: [[String: Any]] = try WordVectors.part("pageText")
    let kinds: [String: [String]] = try WordVectors.part("pageKinds")
    var said = Set<String>()
    var qualities = Set<PictureQuality>()
    for sample in samples {
      let message = try WordVectors.message(sample)
      XCTAssertTrue(WordVectors.isOfAPicture(message))
      let written = try JSONSerialization.jsonObject(with: Data(message.text.utf8))
      XCTAssertEqual(try WordVectors.spelled(written), try WordVectors.spelled(sample))
      said.insert(try WordVectors.kind(message.text))
      if case .setProfile(_, let quality) = message { qualities.insert(quality) }
    }
    XCTAssertEqual(said, Set(try XCTUnwrap(kinds["said"])))
    // A quality this side can ask for and the hub does not know would end the connection.
    XCTAssertEqual(qualities, Set(PictureQuality.allCases))
  }

  /// Everything a line says in a whole view, by kind. With `LIVE_PICTURE_SAID` the texts are written to that file, one
  /// a line, for the hub's own reader (`scripts/check-swift.mjs` with `HUB_DIR`).
  func testAWholeViewSaysEveryKindOfMessageOfAPicture() throws {
    var bench = Bench(quality: .auto, sound: false)
    var texts: [String] = []
    func note(_ effects: [PictureEffect]) { texts += sent(effects).map(\.text) }
    note(bench.line.carrierOpened(now: 0))
    note(bench.line.text(welcome, now: 0))
    note(bench.line.text(#"{"t":"refused","stream":1,"command":"open","reason":"codec-unasked","fallback":false,"codec":"hvc1.1.6.L93.B0"}"#, now: 10))
    note(bench.line.text(opened(2), now: 20))
    note(bench.line.text(#"{"t":"profile","stream":2,"served":"low","codecPath":"as-is","reduced":null,"auto":{"step":"mid","why":"codec-unasked","codec":"avc1.640028"}}"#, now: 30))
    note(bench.config(configA, stream: 2, now: 40))
    for at in 0..<40 { note(bench.picture(at * 50, flags: at == 0 ? TrialWire.keyframe : 0, stream: 2, bytes: 40_000, now: 50 + at * 50)) }
    note(bench.line.setQuality(.high))
    note(bench.line.setSound(true, now: 150))
    note(bench.line.decoderLost(now: 2100))
    note(bench.line.stop(now: 2200))

    let kinds: [String: [String]] = try WordVectors.part("pageKinds")
    XCTAssertEqual(Set(try texts.map(WordVectors.kind)), Set(try XCTUnwrap(kinds["said"])))
    if let file = ProcessInfo.processInfo.environment["LIVE_PICTURE_SAID"] {
      try Data((texts.joined(separator: "\n") + "\n").utf8).write(to: URL(fileURLWithPath: file))
    }
  }
}
