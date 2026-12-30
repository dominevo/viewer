import Foundation
import XCTest

import LiveCallCarriers
import LiveCallCore

@testable import LiveCallOwner

/// The system's call layer, the hub and the phone around the owner of doorbell calls. What happens is one list, in the
/// order it happened.
final class Desk: CallSystem {
  let entries = Log()
  let clock = FakeClock()
  var isChosen = true
  private(set) var audios: [FakeAudio] = []
  private(set) var carriers: [FakeCarrier] = []
  private(set) var states: [DoorbellState] = []
  private(set) var lines: [String] = []
  /// The questions about a pass that wait for their answer.
  private(set) var questions: [(verb: CallLiveVerb, callId: String, answer: (Int?, Data, URL?) -> Void)] = []
  private(set) var asked: [String] = []
  private(set) var requests: [URLRequest] = []
  /// What the hub answers to a request for a ticket; `nil`: no answer.
  var ticketStatus: Int? = 200
  var tickets: [URLRequest] { requests.filter { $0.url?.path.hasSuffix("auth.mintSocketTicket") == true } }
  /// Holds the hub's answers to the requests made with a pass.
  var isHolding = false
  private var held: [() -> Void] = []
  private(set) var calls: DoorbellCalls!

  static let first = DoorbellRing(uuid: UUID(), callId: "cid-1", camera: 42, hubKey: "slot")

  init() {
    calls = DoorbellCalls(
      queue: clock, isChosen: { [unowned self] in isChosen },
      audio: { [unowned self] in
        let audio = FakeAudio(log: entries)
        audios.append(audio)
        return audio
      },
      carriers: CarrierMakers(
        socket: { [unowned self] _, _ in make() }, channel: { [unowned self] ask in make(ask) }),
      passes: { [unowned self] verb, ring, answer in
        asked.append("\(verb) \(ring.callId)")
        entries.lines.append("pass \(verb)")
        questions.append((verb, ring.callId, answer))
      },
      send: { [unowned self] request, answered in
        requests.append(request)
        let answer = { self.serve(request, answered) }
        if isHolding { held.append(answer) } else { answer() }
      },
      prepareAudio: { [unowned self] _ in entries.lines.append("category") }, system: self,
      log: { [unowned self] line, camera in lines.append("\(camera) \(line)") })
  }

  var log: [String] {
    get { entries.lines }
    set { entries.lines = newValue }
  }

  private(set) var offers: [(Secret) -> Void] = []

  private func make(_ ask: ChannelCarrier.Ask? = nil) -> Carrier {
    let carrier = FakeCarrier(log: entries)
    carriers.append(carrier)
    if let ask { offers.append { ask($0) { _ in } } }
    return carrier
  }

  private func serve(_ request: URLRequest, _ answered: (Int?, Data) -> Void) {
    let path = request.url?.path ?? ""
    let body: String
    if path.hasSuffix("auth.mintSocketTicket") {
      guard ticketStatus == 200 else { return answered(ticketStatus, Data()) }
      body = #"{"result":{"data":{"json":{"ticket":"tkt-s3cr3t","expiresAt":1}}}}"#
    } else if path.hasSuffix("auth.openMediaChannel") {
      body = #"{"result":{"data":{"json":{"answer":"answer-s3cr3t"}}}}"#
    } else {
      return answered(201, Data(#"{"sid":"sid-s3cr3t"}"#.utf8))
    }
    answered(200, Data(body.utf8))
  }

  func release() {
    isHolding = false
    let waiting = held
    held = []
    waiting.forEach { $0() }
    clock.settle()
  }

  // MARK: CallSystem

  func end(_ uuid: UUID, _ how: SystemCallEnd) { entries.lines.append("system end \(how)") }
  func mute(_ uuid: UUID, muted: Bool) { entries.lines.append("system mute \(muted)") }
  func state(_ state: DoorbellState) { states.append(state) }
  func talkRefused(_ ring: DoorbellRing, _ reason: TalkRefusal) { entries.lines.append("talk refused \(reason)") }

  // MARK: what happens

  func ring(_ ring: DoorbellRing = Desk.first) {
    calls.ring(ring) { entries.lines.append("report") }
    clock.settle()
  }

  static func pass(camera: Int = 42, hubBase: String = "https://hub.test") -> Data {
    Data(#"{"deviceId":\#(camera),"talk":true,"token":"tok-s3cr3t","expiresAt":1,"hubBase":"\#(hubBase)"}"#.utf8)
  }

  /// Answers the oldest question of a ring that waits.
  func reply(_ verb: CallLiveVerb = .get, status: Int? = 200, body: Data = Desk.pass(), callId: String = "cid-1") {
    guard let at = questions.firstIndex(where: { $0.verb == verb && $0.callId == callId }) else {
      return XCTFail("nobody asked \(verb)")
    }
    questions.remove(at: at).answer(status, body, URL(string: "https://asked.test")!)
    clock.settle()
  }

  func greet(_ carrier: Int = 0, features: String = #""sound","talk","sound-only""#) {
    guard carriers.indices.contains(carrier) else { return XCTFail("no line") }
    carriers[carrier].emit(.opened)
    carriers[carrier].emit(.text(#"{"t":"welcome","limits":{"streams":4},"features":[\#(features)]}"#))
    clock.settle()
  }

  /// The ring, its pass and its line.
  func ringing(_ ring: DoorbellRing = Desk.first) {
    self.ring(ring)
    reply(callId: ring.callId)
    greet(carriers.count - 1)
  }

  func answer(_ ring: DoorbellRing = Desk.first) {
    calls.answer(ring.uuid) { [unowned self] in entries.lines.append($0 ? "fulfil" : "fail") }
    clock.settle()
  }

  @discardableResult
  func activate() -> Bool {
    let isOurs = calls.activated()
    clock.settle()
    return isOurs
  }

  func deactivate() {
    calls.deactivated()
    clock.settle()
  }

  func end(_ how: RingEnd, _ ring: DoorbellRing = Desk.first) {
    calls.end(ring.uuid, how)
    clock.settle()
  }

  func mute(_ muted: Bool, _ ring: DoorbellRing = Desk.first) {
    calls.mute(ring.uuid, muted: muted)
    clock.settle()
  }

  /// The camera's sound, at its pace.
  func hear(_ carrier: Int = 0, frames: Int = 5) {
    let line = carriers[carrier]
    line.emit(.text(#"{"t":"opened","stream":1,"audio":true,"talk":true}"#))
    line.emit(.bytes(Phone.message(kind: .audioConfig, epoch: 1, timeMs: 0, payload: Phone.configPayload(), stream: 1)))
    for _ in 0..<frames {
      line.emit(.bytes(Phone.message(kind: .audioFrame, epoch: 1, timeMs: clock.now, payload: [1, 0], stream: 1)))
      clock.advance(32)
    }
    clock.advance(100)
  }

  /// Answered, activated and heard.
  func live() {
    ringing()
    answer()
    activate()
    hear()
  }

  func unmuteAndTalk(_ carrier: Int = 0) {
    mute(false)
    carriers[carrier].emit(.text(#"{"t":"talk.started","stream":1}"#))
    clock.advance(LiveCall.unmuteGuardMs)
  }

  func speak(_ audio: Int = 0) {
    clock.advance(40)
    audios[audio].events?(.microphone([Int16](repeating: 9000, count: 320), ageMs: 40))
    clock.settle()
  }

  func count(_ line: String) -> Int { log.filter { $0 == line }.count }
  var hangUps: Int { asked.filter { $0.hasPrefix("hangUp") }.count }
}
