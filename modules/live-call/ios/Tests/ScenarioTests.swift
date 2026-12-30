import XCTest

@testable import LiveCallCore

/// `vectors/scenarios.json`: the same steps and the same outcomes as in Kotlin.
final class ScenarioTests: XCTestCase {
  func testTalk() throws {
    try run("talk") { Asking(TalkOrder()) } step: { talk, event in
      let said = Self.talk(&talk.subject, &talk.asks, event)
      return said
    }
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
    try run("call") { Asking(CallLine(camera: 42)) } step: { call, event in Self.call(&call.subject, &call.asks, event) }
  }

  func testPass() throws {
    try run("pass") { PassNeed() } step: { need, event in
      switch event.name {
      case "own": need.own()
      case "own-failed": need.ownFailed()
      case "handed": need.handed(endsMs: event.now + event.number(0))
      case "refused": need.refused()
      case "out-of-reach": need.reach(isOut: true)
      case "reached": need.reach(isOut: false)
      case "over": need.over()
      case "next": return [need.nextMs(now: event.now).map(String.init) ?? "-"]
      default: break
      }
      return [need.needs(now: event.now) ? "yes" : "no"]
    }
  }

  /// The whole answered call: what it is after each step. Times count from the first.
  func testOwner() throws {
    try run("owner") { Phone() } step: { phone, event in
      phone.clock.advance(1000 + event.now - phone.clock.now)
      switch event.name {
      case "prepare": phone.call.prepare(camera: 42, hub: phone.hub.access)
      case "opened": phone.carrier.emit(.opened)
      case "text": phone.carrier.emit(.text(event.rest))
      case "answer": phone.call.answer()
      case "activated": phone.call.systemActivated()
      case "lost": phone.carrier.drop()
      default: break
      }
      phone.clock.settle()
      let status = phone.call.status
      if case .ended(let end) = status.state { return ["ended \(status.sound) \(end)"] }
      return ["\(status.state) \(status.sound)"]
    }
  }

  func testAReplyToTheLineThatWasLostIsNotTakenByTheNextOne() throws {
    var (lost, old) = Self.lineAtTheFirstAsk()
    _ = lost.carrierEnded(now: 200)
    var (next, new) = Self.lineAtTheFirstAsk()
    XCTAssertEqual(old.number, new.number)
    XCTAssertEqual(next.sessionGranted(Secret("old"), ask: old, now: 300), [])
    XCTAssertEqual(next.sessionRefused(status: 409, reason: "busy", ask: old, now: 300), [])
    XCTAssertEqual(next.sessionGranted(Secret("new"), ask: new, now: 300), [.send(.talkStart(stream: 1, session: Secret("new")))])
  }

  private static func lineAtTheFirstAsk() -> (CallLine, TalkAsk) {
    var line = CallLine(camera: 42)
    _ = line.answer(now: 0)
    _ = line.carrierOpened(now: 0)
    _ = line.text(#"{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}"#, now: 10)
    _ = line.text(#"{"t":"opened","stream":1,"audio":true,"talk":true}"#, now: 20)
    let effects = line.setMuted(false, now: 30)
    guard case .askTalkSession(let ask)? = effects.last else { fatalError("\(effects)") }
    return (line, ask)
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

  /// The requests a subject has made, by their number. A reply names the newest, or with `#2` that one.
  private struct Asks {
    private var made: [Int: TalkAsk] = [:]
    private var newest = 0

    mutating func take(_ ask: TalkAsk) {
      made[ask.number] = ask
      newest = ask.number
    }

    func of(_ event: Event) -> TalkAsk { made[event.words.last { $0.hasPrefix("#") }.map { Int($0.dropFirst())! } ?? newest]! }
  }

  private struct Asking<Subject> {
    var subject: Subject
    var asks = Asks()
    init(_ subject: Subject) { self.subject = subject }
  }

  private static func frame(_ spokenAtMs: Int) -> VoiceFrame {
    VoiceFrame(payload: [UInt8](repeating: 0x11, count: 320), spokenAtMs: spokenAtMs)
  }

  private static func talk(_ talk: inout TalkOrder, _ asks: inout Asks, _ event: Event) -> [String] {
    let now = event.now
    func said(_ effects: [TalkEffect]) -> [String] {
      effects.map { effect in
        if case .askSession(let ask) = effect { asks.take(ask) }
        if case .renewSession(_, let ask) = effect { asks.take(ask) }
        return Self.said(effect)
      }
    }
    switch event.name {
    case "unmute": return said(talk.setMuted(false, now: now))
    case "mute": return said(talk.setMuted(true, now: now))
    case "hang-up": return said(talk.hangUp(now: now))
    case "granted": return said(talk.sessionGranted(Secret(event.words[0]), ask: asks.of(event), now: now))
    case "refused":
      return said(talk.sessionRefused(status: event.word(0).flatMap(Int.init), reason: event.word(1), ask: asks.of(event), now: now))
    case "started": return said(talk.heard(.started, now: now))
    case "ack": return said(talk.heard(.heard(seq: event.number(0)), now: now))
    case "hub-refused": return said(talk.heard(.refused(reason: event.words[0]), now: now))
    case "hub-ended": return said(talk.heard(.ended(reason: event.words[0]), now: now))
    case "voice": return said(talk.voice(frame(event.number(0)), now: now, waitingBytes: event.number(1)))
    case "voices": return voices(&talk, from: now, to: event.number(0))
    case "tick": return said(talk.tick(now: now))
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
    case .renewSession(let session, _): return "renew \(session.exposed)"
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

  private static func call(_ call: inout CallLine, _ asks: inout Asks, _ event: Event) -> [String] {
    let now = event.now
    func said(_ effects: [CallEffect]) -> [String] {
      effects.map { effect in
        if case .askTalkSession(let ask) = effect { asks.take(ask) }
        if case .renewTalkSession(_, let ask) = effect { asks.take(ask) }
        return Self.said(effect)
      }
    }
    switch event.name {
    case "opened": return said(call.carrierOpened(now: now))
    case "lost": return said(call.carrierEnded(now: now))
    case "answer": return said(call.answer(now: now))
    case "unmute": return said(call.setMuted(false, now: now))
    case "mute": return said(call.setMuted(true, now: now))
    case "hang-up": return said(call.hangUp(now: now))
    case "granted": return said(call.sessionGranted(Secret(event.words[0]), ask: asks.of(event), now: now))
    case "voice": return said(call.voice(frame(event.number(0)), now: now, waitingBytes: event.number(1)))
    case "text": return said(call.text(event.rest, now: now))
    case "bytes": return said(call.binary(Data(hex: event.words.joined()), now: now))
    case "tick": return said(call.tick(now: now))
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
    case .renewTalkSession(let session, _): return "renew \(session.exposed)"
    case .soundConfig(let config): return "config \(config.sampleRate) \(config.channels)"
    case .sound(let frame): return "sound \(frame.timeMs)"
    case .told(let news): return "told \(said(news))"
    }
  }

  private static func said(_ news: CallNews) -> String {
    switch news {
    case .ready: return "ready"
    case .reopening: return "reopening"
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
