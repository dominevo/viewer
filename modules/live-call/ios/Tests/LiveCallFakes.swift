import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

final class Log {
  var lines: [String] = []
}

/// Time that moves only when the test says so.
final class FakeClock: CallClock {
  private(set) var now = 1000
  private var waiting: [(at: Int, order: Int, run: () -> Void)] = []
  private var order = 0
  private var queued: [() -> Void] = []

  func after(_ ms: Int, _ run: @escaping () -> Void) {
    order += 1
    waiting.append((now + ms, order, run))
  }

  func soon(_ run: @escaping () -> Void) { queued.append(run) }

  /// What was put behind the present work runs now.
  func settle() {
    while !queued.isEmpty { queued.removeFirst()() }
  }

  func advance(_ ms: Int) {
    let end = now + ms
    var runs = 0
    settle()
    while let next = waiting.enumerated().filter({ $0.element.at <= end }).min(by: { ($0.element.at, $0.element.order) < ($1.element.at, $1.element.order) }) {
      waiting.remove(at: next.offset)
      now = max(now, next.element.at)
      next.element.run()
      settle()
      runs += 1
      if runs > 100_000 { return XCTFail("a timer that does not move on") }
    }
    now = end
  }

  /// The phone slept: the time passed and no timer ran.
  func jump(_ ms: Int) { now += ms }
}

final class FakeCarrier: Carrier {
  private let log: Log
  private var events: ((CarrierEvent) -> Void)?
  var waitingBytes = 0
  var isClosed = false
  var pongs = false
  private(set) var voices: [[UInt8]] = []
  private(set) var opened: [Int] = []

  init(log: Log) { self.log = log }

  func open(_ events: @escaping (CarrierEvent) -> Void) { self.events = events }
  func emit(_ event: CarrierEvent) { events?(event) }
  /// The link breaks.
  func drop() {
    isClosed = true
    emit(.ended(.failed))
  }

  func send(_ message: PageMessage) {
    let fields = try? JSONSerialization.jsonObject(with: Data(message.text.utf8)) as? [String: Any]
    log.lines.append("send \(fields?["t"] ?? "?")")
    if case .open(let stream, _) = message { opened.append(stream) }
    if pongs, case .ping(let id) = message { emit(.text(#"{"t":"pong","id":\#(id)}"#)) }
  }

  func send(_ message: Data) {
    guard case .success(let read) = MediaWire.read(message) else { return }
    voices.append([UInt8](read.payload))
    emit(.text(#"{"t":"talk.ack","stream":1,"seq":\#(read.header.seq)}"#))
  }

  func close(code: Int) {
    isClosed = true
    log.lines.append("close \(code)")
    emit(.ended(.closed(code: code)))
  }
}

final class FakeAudio: CallAudio {
  private let log: Log
  private(set) var events: ((CallAudioEvent) -> Void)?
  var isStartable = true
  var microphone = MicrophoneStart.open
  private(set) var starts = 0
  private(set) var attempts = 0
  private(set) var opens = 0
  /// Runs before the answer to an open, as the real audio says `changed` for an input that no longer fits.
  var beforeOpened: (() -> Void)?
  private(set) var stops = 0
  private(set) var hasTap = false
  private(set) var played: [Data] = []
  var isPlayable = true
  private(set) var rates: [Int] = []

  init(log: Log) { self.log = log }

  func start(_ events: @escaping (CallAudioEvent) -> Void) -> Bool {
    attempts += 1
    guard isStartable else { return false }
    self.events = events
    starts += 1
    log.lines.append("audio start")
    return true
  }

  func stop() {
    stops += 1
    hasTap = false
    events = nil
    log.lines.append("audio stop")
  }

  func sound(_ config: SoundConfig) { rates.append(config.sampleRate) }

  func play(_ frame: Data) -> Bool {
    guard isPlayable else { return false }
    played.append(frame)
    log.lines.append("play \(frame.first ?? 0)")
    return true
  }

  func openMicrophone(_ opened: @escaping (MicrophoneStart) -> Void) {
    opens += 1
    beforeOpened?()
    if microphone == .open {
      hasTap = true
      log.lines.append("mic open")
    }
    opened(microphone)
  }

  func closeMicrophone() {
    if hasTap { log.lines.append("mic close") }
    hasTap = false
  }

  func setRoute(_ route: CallRoute) { log.lines.append("route \(route.rawValue)") }
}

/// The hub as the call reaches it: the carriers it was given, and the answers it still waits for.
final class FakeHub {
  private let log: Log
  private let address: URL
  private(set) var carriers: [FakeCarrier] = []
  private(set) var kinds: [String] = []
  private(set) var dials = 0
  var isRefusing = false
  private var talk: [(TalkReply) -> Void] = []
  private var clock: FakeClock

  init(log: Log, address: URL, clock: FakeClock) {
    self.log = log
    self.address = address
    self.clock = clock
  }

  var access: HubAccess {
    HubAccess(
      address: address,
      ticket: { [unowned self] answered in
        dials += 1
        answered(isRefusing ? nil : Secret("s3cr3t-ticket"))
      },
      channel: { _, answered in answered(Secret("s3cr3t-answer")) },
      talkSession: { [unowned self] _, renew, answered in
        log.lines.append(renew == nil ? "ask talk" : "renew talk")
        talk.append(answered)
      })
  }

  var makers: CarrierMakers {
    CarrierMakers(
      socket: { [unowned self] _, _ in make("socket") },
      channel: { [unowned self] _ in
        dials += 1
        return make("channel")
      })
  }

  private func make(_ kind: String) -> Carrier {
    kinds.append(kind)
    let carrier = FakeCarrier(log: log)
    carriers.append(carrier)
    return carrier
  }

  func answerTalk(_ reply: TalkReply) {
    guard !talk.isEmpty else { return XCTFail("nobody asked") }
    talk.removeFirst()(reply)
    clock.settle()
  }
}

/// A call and everything around it.
final class Phone {
  private let entries = Log()
  let clock = FakeClock()
  let audio: FakeAudio
  let hub: FakeHub
  let call: LiveCall
  private(set) var news: [LiveCallNews] = []
  private var soundMs = 0

  init(address: String = "https://hub.test") {
    let entries = entries
    audio = FakeAudio(log: entries)
    let hub = FakeHub(log: entries, address: URL(string: address)!, clock: clock)
    self.hub = hub
    var heard: (LiveCallNews) -> Void = { _ in }
    call = LiveCall(clock: clock, audio: audio, carriers: hub.makers) { heard($0) }
    var lastState: LiveCallState?
    heard = { [unowned self] item in
      news.append(item)
      if case .status(let status) = item, status.state != lastState {
        lastState = status.state
        if case .ended = status.state { entries.lines.append("state ended") }
      }
    }
  }

  var log: [String] {
    get { entries.lines }
    set { entries.lines = newValue }
  }

  var carrier: FakeCarrier { hub.carriers.last! }
  var voices: [[UInt8]] { hub.carriers.flatMap(\.voices) }
  /// The numbers of the streams asked of the line that is on.
  var opened: [Int] { carrier.opened }
  var refusals: [TalkRefusal] { news.compactMap { if case .talkRefused(let why) = $0 { return why } else { return nil } } }

  var statuses: [LiveCallStatus] { news.compactMap { if case .status(let status) = $0 { return status } else { return nil } } }

  /// The states the call said, one after another.
  var states: [LiveCallState] {
    news.compactMap { if case .status(let status) = $0 { return status.state } else { return nil } }
      .reduce(into: []) { if $0.last != $1 { $0.append($1) } }
  }

  static func live() -> Phone {
    let phone = Phone()
    phone.answerAndHear()
    XCTAssertEqual(phone.call.status.state, .live)
    return phone
  }

  func ring() {
    call.prepare(camera: 42, hub: hub.access)
    clock.settle()
    greet()
  }

  func greet() {
    clock.settle()
    carrier.emit(.opened)
    hubSays(#"{"t":"welcome","limits":{"streams":4},"features":["sound","talk","sound-only"]}"#)
  }

  func hubSays(_ text: String) {
    carrier.emit(.text(text))
    clock.settle()
  }

  func hubOpens(canTalk: Bool = true) { hubSays(#"{"t":"opened","stream":1,"audio":true,"talk":\#(canTalk)}"#) }

  func answerAndHear() {
    ring()
    call.answer()
    call.systemActivated()
    hubOpens()
    config()
    sound(frames: 4)
  }

  func config(rate: Int = 32_000, epoch: Int = 1, stream: Int = 1) {
    let payload = Self.configPayload(rate: rate)
    carrier.emit(.bytes(Self.message(kind: .audioConfig, epoch: epoch, timeMs: 0, payload: payload, stream: stream)))
  }

  static func configPayload(rate: Int = 32_000) -> [UInt8] {
    let codec = Array("mp4a.40.2".utf8)
    let payload: [UInt8] = [1, 1, UInt8(codec.count), 2, 0, 0, UInt8(rate >> 8 & 0xff), UInt8(rate & 0xff)]
    return payload + codec + [0x12, 0x88]
  }

  /// Frames that arrive and whose moment has not come.
  func send(frames: Int, epoch: Int = 1, stream: Int = 1) {
    for _ in 0..<frames {
      // The clock of the camera goes as the phone's does.
      soundMs = max(soundMs + 1, clock.now)
      carrier.emit(.bytes(Self.message(kind: .audioFrame, epoch: epoch, timeMs: soundMs, payload: [UInt8(epoch), 0], stream: stream)))
    }
  }

  /// Frames at the pace of the camera, and then the time the buffer holds them.
  func sound(frames: Int, epoch: Int = 1, stream: Int = 1) {
    for _ in 0..<frames {
      send(frames: 1, epoch: epoch, stream: stream)
      clock.advance(32)
    }
    clock.advance(100)
  }

  /// Unmute, and the hub gives the talk.
  func talk() {
    call.setMuted(false)
    clock.settle()
    hub.answerTalk(.granted(Secret("s3cr3t-session")))
    hubSays(#"{"t":"talk.started","stream":1}"#)
    // Past the little that is still cut after an unmute.
    clock.advance(LiveCall.unmuteGuardMs)
  }

  /// 40 ms from the microphone, just spoken.
  func speak() {
    clock.advance(40)
    hear(ms: 40, endedAgoMs: 0)
  }

  /// A piece of the microphone that was spoken until `endedAgoMs` ago, and arrives now.
  func hear(ms: Int, endedAgoMs: Int, level: Int16 = 9000) {
    audio.events?(.microphone([Int16](repeating: level, count: ms * 8), ageMs: ms + endedAgoMs))
    clock.settle()
  }

  static func message(kind: MediaKind, epoch: Int, timeMs: Int, payload: [UInt8], stream: Int) -> Data {
    var bytes: [UInt8] = [kind.rawValue, 0, 0, UInt8(LiveProtocol.headerBytes), 0, 0, 0, 0]
    bytes += [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: timeMs >> $0) }
    // No presentation offset, then epoch, run and stream.
    bytes += [0, 0, 0, UInt8(epoch), 0, 1, 0, UInt8(stream)]
    return Data(bytes + payload)
  }
}
