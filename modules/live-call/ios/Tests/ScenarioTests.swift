import XCTest

@testable import LiveCallCore

/// `vectors/scenarios.json`: the same steps and the same outcomes as in Kotlin.
final class ScenarioTests: XCTestCase {
  func testTalk() throws {
    try run("talk") { TalkOrder() } step: { talk, event in Self.talk(&talk, event) }
  }

  func testJitter() throws {
    try run("jitter") { JitterBuffer() } step: { buffer, event in
      switch event.name {
      case "frame":
        let frame = SoundFrame(
          timeMs: event.number(0), run: event.number(1), epoch: event.number(2), isAfterJump: event.words.count > 3,
          payload: Data())
        return [buffer.arrived(frame, now: event.now) ? "kept" : "dropped"]
      case "due": return buffer.due(now: event.now).map { "\($0.timeMs)" }
      default: return [buffer.nextAtMs.map(String.init) ?? "-"]
      }
    }
  }

  func testCall() throws {
    try run("call") { CallLine(camera: 42) } step: { call, event in Self.call(&call, event) }
  }

  func testTheBufferHoldsNoMoreThanItMust() {
    var buffer = JitterBuffer()
    for index in 0..<500 { buffer.arrived(SoundFrame(timeMs: index / 5, run: 1, epoch: 1, isAfterJump: false, payload: Data()), now: 0) }
    XCTAssertEqual(buffer.depth, JitterBuffer.framesMax)
  }

  func testFramesOfVoice() {
    var framer = VoiceFramer()
    XCTAssertEqual(framer.add([Int16](repeating: 0, count: 319), endedAtMs: 1000), [])
    // 1 + 640 samples more: two whole frames, and one sample stays.
    let frames = framer.add([Int16](repeating: 1000, count: 322), endedAtMs: 1040)
    XCTAssertEqual(frames.map(\.payload.count), [320, 320])
    XCTAssertEqual(frames.map(\.spokenAtMs), [960, 1000])
    XCTAssertEqual(frames[0].payload, [UInt8](repeating: 0xff, count: 319) + [MuLaw.encode(1000)])
    framer.clear()
    XCTAssertEqual(framer.add([Int16](repeating: 0, count: 319), endedAtMs: 2000), [])
    XCTAssertEqual(framer.add([0], endedAtMs: 2000).first?.payload, [UInt8](repeating: 0xff, count: 320))
  }

  // MARK: -

  private struct Event {
    let now: Int
    let name: String
    let words: [String]
    let rest: String

    init(_ line: String) {
      let parts = line.components(separatedBy: " ")
      now = Int(parts[0])!
      name = parts[1]
      words = Array(parts.dropFirst(2))
      rest = words.joined(separator: " ")
    }

    func number(_ index: Int) -> Int { index < words.count ? Int(words[index])! : 0 }
    func word(_ index: Int) -> String? { words[index] == "-" ? nil : words[index] }
  }

  private func run<Subject>(_ part: String, _ make: () -> Subject, step: (inout Subject, Event) -> [String]) throws {
    for scenario in try Vectors.scenarios(part) {
      let name = try XCTUnwrap(scenario["name"] as? String)
      var subject = make()
      for line in try XCTUnwrap(scenario["steps"] as? [[String]]) {
        XCTAssertEqual(step(&subject, Event(line[0])), Array(line.dropFirst()), "\(name): \(line[0])")
      }
    }
  }

  private static func frame(_ spokenAtMs: Int) -> VoiceFrame {
    VoiceFrame(payload: [UInt8](repeating: 0x11, count: 320), spokenAtMs: spokenAtMs)
  }

  private static func talk(_ talk: inout TalkOrder, _ event: Event) -> [String] {
    let now = event.now
    switch event.name {
    case "unmute": return talk.setMuted(false, now: now).map(said)
    case "mute": return talk.setMuted(true, now: now).map(said)
    case "hang-up": return talk.hangUp(now: now).map(said)
    case "granted": return talk.sessionGranted(Secret(event.words[0]), now: now).map(said)
    case "refused":
      return talk.sessionRefused(status: event.word(0).flatMap(Int.init), reason: event.word(1), now: now).map(said)
    case "started": return talk.heard(.started, now: now).map(said)
    case "ack": return talk.heard(.heard(seq: event.number(0)), now: now).map(said)
    case "hub-refused": return talk.heard(.refused(reason: event.words[0]), now: now).map(said)
    case "hub-ended": return talk.heard(.ended(reason: event.words[0]), now: now).map(said)
    case "voice": return talk.voice(frame(event.number(0)), now: now, waitingBytes: event.number(1)).map(said)
    case "voices": return voices(&talk, from: now, to: event.number(0))
    case "tick": return talk.tick(now: now).map(said)
    default: return [talk.nextMs.map(String.init) ?? "-"]
    }
  }

  /// One frame every 40 ms. Two or more that went one after the other are one entry.
  private static func voices(_ talk: inout TalkOrder, from: Int, to end: Int) -> [String] {
    var said: [String] = []
    var row: [(seq: Int, text: String)] = []
    func close() {
      if let first = row.first, let last = row.last { said.append(row.count > 1 ? "voices \(first.seq)-\(last.seq)" : first.text) }
      row = []
    }
    for now in stride(from: from, to: end, by: 40) {
      let effects = talk.voice(frame(now), now: now, waitingBytes: 0)
      if effects.isEmpty { close() }
      for effect in effects {
        if case .voice(let seq, _, _) = effect {
          row.append((seq, self.said(effect)))
        } else {
          close()
          said.append("@\(now) \(self.said(effect))")
        }
      }
    }
    close()
    return said
  }

  private static func said(_ effect: TalkEffect) -> String {
    switch effect {
    case .askSession: return "ask"
    case .renewSession(let session): return "renew \(session.exposed)"
    case .start(let session): return "start \(session.exposed)"
    case .stop: return "stop"
    case .voice(let seq, let timeMs, let payload): return "voice \(seq) \(timeMs) \(Data(payload.prefix(1)).hex)"
    case .told(let state): return "told \(said(state))"
    }
  }

  private static func said(_ state: TalkState) -> String {
    switch state {
    case .asking: return "asking"
    case .talking: return "talking"
    case .refused(let reason): return "refused \(reason.rawValue)"
    case .ended(let reason): return "ended \(reason.rawValue)"
    }
  }

  private static func call(_ call: inout CallLine, _ event: Event) -> [String] {
    let now = event.now
    switch event.name {
    case "opened": return call.carrierOpened(now: now).map(said)
    case "lost": return call.carrierEnded(now: now).map(said)
    case "answer": return call.answer(now: now).map(said)
    case "unmute": return call.setMuted(false, now: now).map(said)
    case "mute": return call.setMuted(true, now: now).map(said)
    case "hang-up": return call.hangUp(now: now).map(said)
    case "granted": return call.sessionGranted(Secret(event.words[0]), now: now).map(said)
    case "voice": return call.voice(frame(event.number(0)), now: now, waitingBytes: event.number(1)).map(said)
    case "text": return call.text(event.rest, now: now).map(said)
    case "bytes": return call.binary(Data(hex: event.words.joined()), now: now).map(said)
    case "tick": return call.tick(now: now).map(said)
    case "skipped": return ["\(call.skipped)"]
    default: return [call.nextMs.map(String.init) ?? "-"]
    }
  }

  private static func said(_ effect: CallEffect) -> String {
    switch effect {
    case .send(let message):
      let fields = try? JSONSerialization.jsonObject(with: Data(message.text.utf8)) as? [String: Any]
      return "send \(fields?["t"] ?? "?")"
    case .sendVoice(let message):
      guard case .success(let read) = MediaWire.read(message) else { return "voice ?" }
      return "voice \(read.header.seq) \(read.header.timeMs)"
    case .closeCarrier(let code): return "close \(code)"
    case .askTalkSession: return "ask"
    case .renewTalkSession(let session): return "renew \(session.exposed)"
    case .soundConfig(let config): return "config \(config.sampleRate) \(config.channels)"
    case .sound(let frame): return "sound \(frame.timeMs)"
    case .told(let news): return "told \(said(news))"
    }
  }

  private static func said(_ news: CallNews) -> String {
    switch news {
    case .ready: return "ready"
    case .opened(let hasSound, let canTalk): return "opened \(hasSound) \(canTalk)"
    case .state(let word): return "state \(word)"
    case .silent(let reason): return "silent \(reason)"
    case .talk(let state): return "talk \(said(state))"
    case .ended(.hungUp): return "ended hung-up"
    case .ended(.hubTooOld): return "ended hub-too-old"
    case .ended(.noAnswer): return "ended no-answer"
    case .ended(.connectionLost): return "ended connection-lost"
    case .ended(.goodbye(let reason)): return "ended goodbye \(reason)"
    case .ended(.refused(let reason)): return "ended refused \(reason)"
    case .ended(.ended(let reason)): return "ended ended \(reason)"
    }
  }
}
