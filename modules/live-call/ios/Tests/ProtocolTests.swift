import XCTest

@testable import LiveCallCore

/// Every expected value was written by the code of the hub.
final class ProtocolTests: XCTestCase {
  func testNamesAndSizes() throws {
    let limits = try XCTUnwrap(try Vectors.protocolFile()["limits"] as? [String: Any])
    XCTAssertEqual(limits["subprotocol"] as? String, LiveProtocol.subprotocol)
    XCTAssertEqual(limits["route"] as? String, LiveProtocol.route)
    let sizes: [String: Int] = [
      "headerBytes": LiveProtocol.headerBytes, "messageMaxBytes": LiveProtocol.messageMaxBytes,
      "textMaxChars": LiveProtocol.textMaxChars, "offerMaxChars": LiveProtocol.offerMaxChars,
      "channelOpenMaxMs": LiveProtocol.channelOpenMaxMs, "voiceFrameBytes": VoiceRate.frameBytes,
      "voiceLateMaxMs": VoiceRate.lateMaxMs,
    ]
    for (name, size) in sizes { XCTAssertEqual(limits[name] as? Int, size, name) }
    let codes = try XCTUnwrap(limits["closeCodes"] as? [String: Int])
    XCTAssertEqual(codes["normal"], LiveProtocol.CloseCode.normal)
    XCTAssertEqual(codes["protocol-error"], LiveProtocol.CloseCode.protocolError)
  }

  func testWords() throws {
    let words = try XCTUnwrap(try Vectors.protocolFile()["words"] as? [String: [String]])
    let known = [
      "bye": Words.bye, "refusal": Words.refusal, "state": Words.state, "ended": Words.ended, "silence": Words.silence,
      "talkEnd": Words.talkEnd,
    ]
    XCTAssertEqual(words.mapValues(Set.init), known)
  }

  func testVoice() throws {
    for vector in try Vectors.list(Vectors.protocolFile(), "voice") {
      let name = try XCTUnwrap(vector["name"] as? String)
      let payload = [UInt8](Data(hex: try XCTUnwrap(vector["payload"] as? String)))
      let message = MediaWire.voice(
        seq: try XCTUnwrap(vector["seq"] as? Int), timeMs: try XCTUnwrap(vector["timeMs"] as? Int),
        stream: try XCTUnwrap(vector["stream"] as? Int), payload: payload)
      XCTAssertEqual(message?.hex, vector["message"] as? String, name)
    }
  }

  func testAVoiceTheHubWouldNotTakeIsNotWritten() {
    let frame = [UInt8](repeating: 1, count: VoiceRate.frameBytes)
    XCTAssertNotNil(MediaWire.voice(seq: 0, timeMs: 0, stream: 1, payload: frame))
    XCTAssertNil(MediaWire.voice(seq: 0, timeMs: 0, stream: 1, payload: frame + [1]))
    XCTAssertNil(MediaWire.voice(seq: 0, timeMs: 0, stream: 1, payload: []))
    XCTAssertNil(MediaWire.voice(seq: 0, timeMs: 0, stream: 0, payload: frame))
    XCTAssertNil(MediaWire.voice(seq: 0, timeMs: 0, stream: 0x10000, payload: frame))
    XCTAssertNil(MediaWire.voice(seq: -1, timeMs: 0, stream: 1, payload: frame))
    XCTAssertNil(MediaWire.voice(seq: 0, timeMs: -1, stream: 1, payload: frame))
  }

  func testBinaryMessages() throws {
    let kinds: [String: MediaKind] = [
      "video-config": .videoConfig, "video-unit": .videoUnit, "audio-config": .audioConfig, "audio-frame": .audioFrame,
      "still": .still, "voice": .voice,
    ]
    for vector in try Vectors.list(Vectors.protocolFile(), "read") {
      let name = try XCTUnwrap(vector["name"] as? String)
      let message = Data(hex: try XCTUnwrap(vector["message"] as? String)) + Data(count: vector["zeros"] as? Int ?? 0)
      // A slice whose first index is not 0, as a socket may hand it over.
      switch MediaWire.read((Data([9]) + message).dropFirst()) {
      case .failure(let refusal): XCTAssertEqual(refusal.rawValue, vector["refused"] as? String, name)
      case .success(let read):
        let header = try XCTUnwrap(vector["header"] as? [String: Any], name)
        let flags = try XCTUnwrap(header["flags"] as? [String: Bool])
        XCTAssertEqual(read.header.kind, kinds[try XCTUnwrap(header["kind"] as? String)], name)
        XCTAssertEqual(read.header.isAfterJump, flags["discontinuity"], name)
        XCTAssertEqual(Int(read.header.seq), header["seq"] as? Int, name)
        XCTAssertEqual(Int(read.header.timeMs), header["timeMs"] as? Int, name)
        XCTAssertEqual(Int(read.header.ptsMinusDtsMs), header["ptsMinusDtsMs"] as? Int, name)
        XCTAssertEqual(Int(read.header.epoch), header["epoch"] as? Int, name)
        XCTAssertEqual(Int(read.header.run), header["run"] as? Int, name)
        XCTAssertEqual(Int(read.header.stream), header["stream"] as? Int, name)
        XCTAssertEqual(read.payload, message.suffix(try XCTUnwrap(vector["payloadBytes"] as? Int)), name)
      }
    }
  }

  func testNoBytesTrapTheReader() {
    var random = SystemRandomNumberGenerator()
    for _ in 0..<20_000 {
      var bytes = (0..<Int.random(in: 0...64)).map { _ in UInt8.random(in: 0...255, using: &random) }
      if !bytes.isEmpty, Bool.random() { bytes[0] = UInt8.random(in: 1...6) }
      _ = MediaWire.read(Data(bytes))
      if !bytes.isEmpty { bytes[0] = 1 }
      _ = SoundConfig.read(Data(bytes))
    }
  }

  func testSoundConfigs() throws {
    for vector in try Vectors.list(Vectors.protocolFile(), "audioConfig") {
      let name = try XCTUnwrap(vector["name"] as? String)
      switch SoundConfig.read(Data(hex: try XCTUnwrap(vector["bytes"] as? String))) {
      case .failure(let refusal): XCTAssertEqual(refusal.rawValue, vector["refused"] as? String, name)
      case .success(let config):
        let expected = try XCTUnwrap(vector["config"] as? [String: Any], name)
        XCTAssertEqual(config.channels, expected["channels"] as? Int, name)
        XCTAssertEqual(config.sampleRate, expected["sampleRate"] as? Int, name)
        XCTAssertEqual(config.codecString, expected["codecString"] as? String, name)
        XCTAssertEqual(config.specificConfig.hex, expected["specificConfig"] as? String, name)
      }
    }
  }

  func testTextOfTheHub() throws {
    try onASmallStack { try Self.checkTextOfTheHub() }
  }

  /// Far deeper than any message, up to the largest text: the reader says no before it goes down. Foundation has a limit
  /// of its own at 512, which is already past the end of a queue's stack.
  func testATextNestedDeeperThanAStackTakesIsRefused() throws {
    for levels in [500, (LiveProtocol.textMaxChars - 26) / 2] {
      let text = #"{"t":"pong","id":1,"x":"# + String(repeating: "[", count: levels) + String(repeating: "]", count: levels) + "}"
      try onASmallStack { XCTAssertEqual(HubMessage.read(text), .failure(.notJson), "\(levels)") }
    }
  }

  /// A queue's thread has 512 KB of stack, as the one a call reads on; XCTest's main thread has 8 MB.
  private func onASmallStack(_ run: @escaping () throws -> Void) throws {
    let done = expectation(description: "read")
    var thrown: Error?
    DispatchQueue(label: "live-call.test.stack").async {
      XCTAssertFalse(Thread.isMainThread)
      do { try run() } catch { thrown = error }
      done.fulfill()
    }
    wait(for: [done], timeout: 30)
    if let thrown { throw thrown }
  }

  private static func checkTextOfTheHub() throws {
    for vector in try Vectors.list(Vectors.protocolFile(), "hubText") {
      let name = try XCTUnwrap(vector["name"] as? String)
      let filler = String(repeating: "x", count: vector["x"] as? Int ?? 0)
      let text = try XCTUnwrap(vector["text"] as? String).replacingOccurrences(of: "§", with: filler)
      switch HubMessage.read(text) {
      case .failure(let refusal): XCTAssertEqual(refusal.rawValue, vector["refused"] as? String, name)
      case .success(let message):
        let expected = try XCTUnwrap(vector["message"] as? [String: Any], name)
        XCTAssertEqual(NSDictionary(dictionary: fields(message)), NSDictionary(dictionary: expected), name)
      }
    }
  }

  func testTextOfAPhone() throws {
    let messages: [PageMessage] = [
      .hello, .ping(id: 7), .open(stream: 1, camera: 42), .talkStart(stream: 1, session: Secret(#"a "sid"/\ é"#)),
      .talkStop(stream: 1), .close(stream: 1), .bye(reason: "normal"), .bye(reason: "protocol-error"),
    ]
    let expected = try Vectors.list(Vectors.protocolFile(), "pageText")
    XCTAssertEqual(messages.count, expected.count)
    for (message, fields) in zip(messages, expected) {
      let written = try JSONSerialization.jsonObject(with: Data(message.text.utf8)) as? [String: Any]
      XCTAssertEqual(NSDictionary(dictionary: try XCTUnwrap(written)), NSDictionary(dictionary: fields))
    }
  }

  func testMuLaw() throws {
    let muLaw = try XCTUnwrap(try Vectors.protocolFile()["muLaw"] as? [String: Any])
    let samples = try XCTUnwrap(muLaw["samples"] as? [Int]).map { Int16($0) }
    XCTAssertEqual(Data(samples.map(MuLaw.encode)).hex, muLaw["encoded"] as? String)
    XCTAssertEqual((0...255).map { Int(MuLaw.decode(UInt8($0))) }, muLaw["decoded"] as? [Int])
  }

  func testASecretSaysNothingOfItself() {
    let secret = Secret("s3cr3t")
    let effect = CallEffect.send(.talkStart(stream: 1, session: secret))
    var dumped = ""
    dump(effect, to: &dumped)
    dump(secret, to: &dumped)
    for text in ["\(secret)", String(reflecting: secret), "\(effect)", String(reflecting: effect), "\([secret])", dumped] {
      XCTAssertFalse(text.contains("s3cr3t"), text)
    }
    XCTAssertEqual(secret.exposed, "s3cr3t")
  }

  private static func fields(_ message: HubMessage) -> [String: Any] {
    switch message {
    case .welcome(let streams, let features):
      let known: [HubFeature] = [.sound, .talk, .soundOnly]
      return ["t": "welcome", "streams": streams, "features": known.filter(features.contains).map(\.rawValue)]
    case .pong(let id): return ["t": "pong", "id": id]
    case .bye(let reason): return ["t": "bye", "reason": reason]
    case .opened(let stream, let hasSound, let canTalk):
      return ["t": "opened", "stream": stream, "audio": hasSound, "talk": canTalk]
    case .refused(let stream, let command, let reason, let retryAfterS):
      return ["t": "refused", "stream": stream, "command": command, "reason": reason, "retryAfterS": retryAfterS ?? NSNull()]
    case .state(let stream, let word): return ["t": "state", "stream": stream, "state": word]
    case .ended(let stream, let reason, _): return ["t": "ended", "stream": stream, "reason": reason]
    case .audio(let stream, let isOn, let reason):
      return ["t": "audio", "stream": stream, "on": isOn, "reason": reason ?? NSNull()]
    case .talk(let stream, .started): return ["t": "talk.started", "stream": stream]
    case .talk(let stream, .refused(let reason)): return ["t": "talk.refused", "stream": stream, "reason": reason]
    case .talk(let stream, .heard(let seq)): return ["t": "talk.ack", "stream": stream, "seq": seq]
    case .talk(let stream, .ended(let reason)): return ["t": "talk.ended", "stream": stream, "reason": reason]
    }
  }
}
