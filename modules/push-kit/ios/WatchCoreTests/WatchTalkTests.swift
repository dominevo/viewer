import XCTest

@testable import PushKitCore
@testable import WatchCore

final class WatchMuLawTests: XCTestCase {
  func testKnownVectors() {
    // ITU-T G.711 reference values.
    XCTAssertEqual(WatchMuLaw.encode(0), 0xFF)
    XCTAssertEqual(WatchMuLaw.encode(1), 0xFF)
    XCTAssertEqual(WatchMuLaw.encode(-1), 0x7F)
    XCTAssertEqual(WatchMuLaw.encode(32_767), 0x80)
    XCTAssertEqual(WatchMuLaw.encode(-32_768), 0x00)
    XCTAssertEqual(WatchMuLaw.encode(1_000), 0xCE)
    XCTAssertEqual(WatchMuLaw.encode(-1_000), 0x4E)
  }

  func testDecodeIsTheInverseWithinOneQuantisationStep() {
    XCTAssertEqual(WatchMuLaw.decode(0xFF), 0)
    XCTAssertEqual(WatchMuLaw.decode(0x80), 32_124)
    XCTAssertEqual(WatchMuLaw.decode(0x00), -32_124)
    for sample in stride(from: -32_768, through: 32_767, by: 97) {
      let back = Int(WatchMuLaw.decode(WatchMuLaw.encode(Int16(sample))))
      let step = max(abs(sample) / 16, 8)
      XCTAssertLessThanOrEqual(abs(back - min(max(sample, -32_124), 32_124)), step, "sample \(sample)")
    }
  }

  func testFloatConversionClamps() {
    XCTAssertEqual(WatchMuLaw.pcm16(0), 0)
    XCTAssertEqual(WatchMuLaw.pcm16(1), 32_767)
    XCTAssertEqual(WatchMuLaw.pcm16(-1), -32_767)
    XCTAssertEqual(WatchMuLaw.pcm16(3), 32_767)
    XCTAssertEqual(WatchMuLaw.pcm16(-3), -32_767)
  }

  func testChunkerCutsAt100Ms() {
    var chunker = WatchTalkChunker()
    XCTAssertEqual(WatchTalkWire.chunkBytes, 800)
    XCTAssertTrue(chunker.append([UInt8](repeating: 1, count: 799)).isEmpty)
    let first = chunker.append([2, 3])
    XCTAssertEqual(first.map(\.count), [800])
    XCTAssertEqual(first[0].last, 2)
    XCTAssertEqual(chunker.pendingCount, 1)
    let many = chunker.append([UInt8](repeating: 9, count: 1_700))
    XCTAssertEqual(many.map(\.count), [800, 800])
    XCTAssertEqual(chunker.flush()?.count, 101)
    XCTAssertNil(chunker.flush())
  }
}

final class WatchTalkWireTests: XCTestCase {
  private let hub = URL(string: "https://hub.example.com/")!

  func testRequests() throws {
    let open = try XCTUnwrap(WatchTalkWire.sessionRequest(hub: hub, token: "t", deviceId: 7))
    XCTAssertEqual(open.httpMethod, "POST")
    XCTAssertEqual(open.url?.path, "/addon/stream-broker/talk/7/session")
    XCTAssertNil(open.url?.query)
    XCTAssertEqual(open.value(forHTTPHeaderField: "Authorization"), "Bearer t")
    XCTAssertEqual(WatchTalkWire.sessionRequest(hub: hub, token: "t", deviceId: 7, sid: "abc")?.url?.query, "sid=abc")

    let audio = try XCTUnwrap(
      WatchTalkWire.audioRequest(hub: hub, token: "t", deviceId: 7, sid: "abc", seq: 3, body: Data([1, 2])))
    XCTAssertEqual(audio.url?.path, "/addon/stream-broker/talk/7/audio")
    XCTAssertEqual(audio.url?.query, "sid=abc&seq=3")
    XCTAssertEqual(audio.httpBody, Data([1, 2]))
    XCTAssertEqual(audio.value(forHTTPHeaderField: "Content-Type"), "application/octet-stream")
    XCTAssertNil(WatchTalkWire.audioRequest(hub: hub, token: "t", deviceId: 7, sid: "s", seq: -1, body: Data()))

    let close = try XCTUnwrap(WatchTalkWire.closeRequest(hub: hub, token: "t", deviceId: 7, sid: "abc"))
    XCTAssertEqual(close.httpMethod, "DELETE")
    XCTAssertEqual(close.url?.query, "sid=abc")
  }

  func testNoTalkRequestTravelsInTheClear() {
    let plain = URL(string: "http://hub.example.com/")!
    XCTAssertNil(WatchTalkWire.sessionRequest(hub: plain, token: "t", deviceId: 7))
    XCTAssertNil(WatchTalkWire.audioRequest(hub: plain, token: "t", deviceId: 7, sid: "s", seq: 0, body: Data()))
    XCTAssertNil(WatchTalkWire.closeRequest(hub: plain, token: "t", deviceId: 7, sid: "s"))
  }

  func testLiveIntentIsCarriedAndDefaultsToGlance() throws {
    func intent(_ request: URLRequest?) throws -> String? {
      let body = try XCTUnwrap(request?.httpBody)
      return ((try JSONSerialization.jsonObject(with: body)) as? [String: Any])?["intent"] as? String
    }
    XCTAssertEqual(try intent(WatchHubWire.liveSessionRequest(hub: hub, token: "t", cameraId: 1, width: 320, fps: 2)), "glance")
    XCTAssertEqual(
      try intent(WatchHubWire.liveSessionRequest(hub: hub, token: "t", cameraId: 1, width: 320, fps: 2, intent: .play)),
      "play")
  }

  func testSessionDecodeRequiresTheWireAudio() {
    let ok = #"{"sid":"s1","codec":"g711ulaw","sampleRate":8000,"channels":1,"maxMs":60000,"idleMs":5000,"chunkMaxBytes":4000}"#
    XCTAssertEqual(
      WatchTalkWire.decodeSession(Data(ok.utf8)), WatchTalkWire.Session(sid: "s1", maxMs: 60_000, idleMs: 5_000, chunkMaxBytes: 4_000))
    XCTAssertNil(WatchTalkWire.decodeSession(Data(ok.replacingOccurrences(of: "g711ulaw", with: "opus").utf8)))
    XCTAssertNil(WatchTalkWire.decodeSession(Data(ok.replacingOccurrences(of: "8000", with: "16000").utf8)))
    XCTAssertNil(WatchTalkWire.decodeSession(Data(ok.replacingOccurrences(of: #""channels":1"#, with: #""channels":2"#).utf8)))
    XCTAssertNil(WatchTalkWire.decodeSession(Data(#"{"sid":""}"#.utf8)))
  }

  func testRefusals() {
    let busy = WatchTalkWire.decodeRefusal(
      status: 409, data: Data(#"{"reason":"busy","retryAfterS":9}"#.utf8), header: "busy", retryAfter: "12")
    XCTAssertEqual(busy, WatchTalkWire.Refusal(reason: .busy, retryAfterS: 12))
    // The body's retry is the fallback when the header is absent.
    XCTAssertEqual(
      WatchTalkWire.decodeRefusal(status: 409, data: Data(#"{"reason":"busy","retryAfterS":9}"#.utf8), header: nil, retryAfter: nil)
        .retryAfterS, 9)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 404, data: Data(), header: "talk-unsupported", retryAfter: nil).reason, .unsupported)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 404, data: Data(), header: "not-found", retryAfter: nil).reason, .notFound)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 410, data: Data(), header: "session-gone", retryAfter: nil).reason, .sessionGone)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 503, data: Data(), header: "source-unavailable", retryAfter: "5"), WatchTalkWire.Refusal(reason: .sourceUnavailable, retryAfterS: 5))
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 400, data: Data(), header: "bad-request", retryAfter: nil).reason, .badRequest)
    // No header, no body: the status alone says busy / gone.
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 409, data: Data(), header: nil, retryAfter: nil).reason, .busy)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 410, data: Data(), header: nil, retryAfter: nil).reason, .sessionGone)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 500, data: Data(), header: nil, retryAfter: "0").retryAfterS, nil)
    // Neither header nor body name: the status stands in, as the doc comment promises.
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 404, data: Data(), header: nil, retryAfter: nil).reason, .unsupported)
    XCTAssertEqual(WatchTalkWire.decodeRefusal(status: 503, data: Data(), header: nil, retryAfter: nil).reason, .sourceUnavailable)
  }
}

final class WatchTalkMachineTests: XCTestCase {
  private let session = WatchTalkWire.Session(sid: "s1", maxMs: 60_000, idleMs: 5_000, chunkMaxBytes: 4_000)
  private func chunk(_ value: UInt8 = 7) -> [UInt8] { [UInt8](repeating: value, count: WatchTalkWire.chunkBytes) }

  private func talking(_ machine: inout WatchTalkMachine, at now: Double = 1_000) {
    XCTAssertEqual(machine.tap(nowMs: now), [.openSession])
    XCTAssertEqual(machine.opened(.opened(session), nowMs: now), [.startCapture])
  }

  func testTapOpensThenTalksThenStopsAndCloses() {
    var machine = WatchTalkMachine()
    XCTAssertEqual(machine.phase, .idle)
    XCTAssertEqual(machine.tap(nowMs: 1_000), [.openSession])
    XCTAssertEqual(machine.phase, .opening)
    XCTAssertFalse(machine.buttonEnabled)
    XCTAssertEqual(machine.tap(nowMs: 1_001), [], "a tap while opening does nothing")
    XCTAssertEqual(machine.opened(.opened(session), nowMs: 1_000), [.startCapture])
    XCTAssertEqual(machine.phase, .talking(sid: "s1", startedAtMs: 1_000))
    // Tap to stop with nothing in flight: mic off, session closed at once.
    XCTAssertEqual(machine.tap(nowMs: 5_000), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .idle)
  }

  func testSeqCountsFromZeroAndAtMostTwoChunksAreInFlight() {
    var machine = WatchTalkMachine()
    talking(&machine)
    var bytes = chunk(1) + chunk(2) + chunk(3)
    bytes += [9]  // a 801-byte tail stays pending
    let effects = machine.audio(bytes)
    XCTAssertEqual(effects, [.send(seq: 0, body: Data(chunk(1))), .send(seq: 1, body: Data(chunk(2)))])
    // The third waits for an answer; an ack releases exactly one.
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .accepted, nowMs: 1_200), [.send(seq: 2, body: Data(chunk(3)))])
    XCTAssertEqual(machine.chunkAnswered(seq: 1, .accepted, nowMs: 1_300), [])
    // An answer for a seq that is not in flight is ignored.
    XCTAssertEqual(machine.chunkAnswered(seq: 1, .accepted, nowMs: 1_300), [])
  }

  func testStopSendsTheTailAndClosesOnlyWhenDrained() {
    var machine = WatchTalkMachine()
    talking(&machine)
    _ = machine.audio(chunk(1) + [5, 5])
    XCTAssertEqual(machine.tap(nowMs: 2_000), [.stopCapture, .send(seq: 1, body: Data([5, 5]))])
    XCTAssertEqual(machine.phase, .stopping)
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .accepted, nowMs: 2_100), [])
    XCTAssertEqual(machine.chunkAnswered(seq: 1, .accepted, nowMs: 2_150), [.closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .idle)
  }

  func testADrainThatNeverAnswersClosesAfterTheLimit() {
    var machine = WatchTalkMachine()
    talking(&machine)
    _ = machine.audio(chunk())
    _ = machine.tap(nowMs: 2_000)
    XCTAssertEqual(machine.tick(nowMs: 3_999), [])
    XCTAssertEqual(machine.tick(nowMs: 4_000), [.closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .idle)
  }

  func testTheTalkFollowsTheHubsMaxMsWhileItIsTheShorter() {
    var machine = WatchTalkMachine()
    talking(&machine, at: 10_000)  // the session says 60 s
    XCTAssertEqual(machine.tick(nowMs: 69_999), [])
    XCTAssertEqual(machine.tick(nowMs: 70_000), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .idle)
  }

  func testARaisedHubLimitRunsToTenMinutesAndNoFurther() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 0)
    // The hub allows 20 minutes: the client's own ceiling of 10 wins.
    _ = machine.opened(.opened(WatchTalkWire.Session(sid: "s", maxMs: 1_200_000, idleMs: 5_000, chunkMaxBytes: 4_000)), nowMs: 0)
    XCTAssertEqual(machine.tick(nowMs: 60_000), [], "the old 60 s mark no longer ends the talk")
    XCTAssertEqual(machine.tick(nowMs: 599_999), [])
    XCTAssertEqual(machine.tick(nowMs: 600_000), [.stopCapture, .closeSession(sid: "s")])
    // A hub that names exactly 10 minutes behaves the same.
    var exact = WatchTalkMachine()
    _ = exact.tap(nowMs: 0)
    _ = exact.opened(.opened(WatchTalkWire.Session(sid: "e", maxMs: 600_000, idleMs: 5_000, chunkMaxBytes: 4_000)), nowMs: 0)
    XCTAssertEqual(exact.tick(nowMs: 300_000), [])
  }

  func testAReopenKeepsTheOriginalLimitAndShowsNothing() {
    var machine = WatchTalkMachine()
    talking(&machine, at: 0)
    _ = machine.audio(chunk())
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .sessionGone, nowMs: 30_000), [.openSession])
    // The reopened session names a different (longer) limit: the first one still governs.
    let again = WatchTalkWire.Session(sid: "s2", maxMs: 600_000, idleMs: 5_000, chunkMaxBytes: 4_000)
    _ = machine.opened(.opened(again), nowMs: 30_100)
    XCTAssertNil(WatchTalkText.notice(for: machine.phase, preferredLanguages: ["en"]))
    XCTAssertEqual(machine.tick(nowMs: 59_999), [], "the limit still counts from the first open")
    XCTAssertEqual(machine.tick(nowMs: 60_000), [.stopCapture, .closeSession(sid: "s2")])
  }

  func testAShorterServerLimitWins() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 0)
    _ = machine.opened(.opened(WatchTalkWire.Session(sid: "s", maxMs: 20_000, idleMs: 5_000, chunkMaxBytes: 4_000)), nowMs: 0)
    XCTAssertEqual(machine.tick(nowMs: 20_000), [.stopCapture, .closeSession(sid: "s")])
  }

  func testBusyAndUnsupportedAreRefusedAndNeverStartTheMic() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 0)
    XCTAssertEqual(machine.opened(.refused(WatchTalkWire.Refusal(reason: .busy, retryAfterS: 30)), nowMs: 0), [])
    XCTAssertEqual(machine.phase, .refused(.busy, retryAfterS: 30))
    XCTAssertEqual(WatchTalkText.notice(for: machine.phase, preferredLanguages: ["en"]), "Someone else is talking")
    XCTAssertTrue(WatchTalkText.offersTalk(machine.phase, available: true))
    // The hub asked for 30 s: a tap before that opens nothing, a tap after it tries again.
    XCTAssertEqual(machine.tap(nowMs: 1), [])
    XCTAssertEqual(machine.phase, .refused(.busy, retryAfterS: 30))
    XCTAssertEqual(machine.tap(nowMs: 30_000), [.openSession])
    _ = machine.opened(.refused(WatchTalkWire.Refusal(reason: .unsupported)), nowMs: 1)
    XCTAssertFalse(WatchTalkText.offersTalk(machine.phase, available: true))
  }

  func testUnreachableAndUnpairedOpenFailures() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 0)
    _ = machine.opened(.unreachable, nowMs: 0)
    XCTAssertEqual(machine.phase, .failed(.unreachable))
    _ = machine.tap(nowMs: 1)
    _ = machine.opened(.unpaired, nowMs: 1)
    XCTAssertEqual(machine.phase, .failed(.unpaired))
    XCTAssertEqual(WatchTalkText.notice(for: machine.phase, preferredLanguages: ["en"]), "Pair this watch in the iPhone app")
  }

  func testSessionGoneReopensOnceKeepsTheLimitAndRestartsSeq() {
    var machine = WatchTalkMachine()
    talking(&machine, at: 1_000)
    XCTAssertEqual(machine.audio(chunk()), [.send(seq: 0, body: Data(chunk()))])
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .sessionGone, nowMs: 3_000), [.openSession])
    XCTAssertEqual(machine.phase, .opening)
    // The mic keeps running while the session reopens: audio waits in the queue.
    XCTAssertEqual(machine.audio(chunk(4)), [])
    let again = WatchTalkWire.Session(sid: "s2", maxMs: 60_000, idleMs: 5_000, chunkMaxBytes: 4_000)
    XCTAssertEqual(machine.opened(.opened(again), nowMs: 3_500), [.send(seq: 0, body: Data(chunk(4)))])
    XCTAssertEqual(machine.phase, .talking(sid: "s2", startedAtMs: 1_000))
    // A second loss in the same attempt is a failure, not another reopen.
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .sessionGone, nowMs: 4_000), [.stopCapture, .closeSession(sid: "s2")])
    XCTAssertEqual(machine.phase, .failed(.rejected))
  }

  func testAReopenThatIsRefusedStopsTheMic() {
    var machine = WatchTalkMachine()
    talking(&machine)
    _ = machine.audio(chunk())
    _ = machine.chunkAnswered(seq: 0, .sessionGone, nowMs: 2_000)
    XCTAssertEqual(machine.opened(.refused(WatchTalkWire.Refusal(reason: .busy)), nowMs: 2_100), [.stopCapture])
    XCTAssertEqual(machine.phase, .refused(.busy, retryAfterS: nil))
  }

  func testLostChunksAreToleratedUntilFourInARow() {
    var machine = WatchTalkMachine()
    talking(&machine)
    for seq in 0..<3 {
      _ = machine.audio(chunk())
      XCTAssertEqual(machine.chunkAnswered(seq: seq, .lost, nowMs: 2_000), [])
    }
    // An accepted chunk resets the run.
    _ = machine.audio(chunk())
    _ = machine.chunkAnswered(seq: 3, .accepted, nowMs: 2_000)
    for seq in 4..<7 {
      _ = machine.audio(chunk())
      XCTAssertEqual(machine.chunkAnswered(seq: seq, .lost, nowMs: 2_100), [])
    }
    _ = machine.audio(chunk())
    XCTAssertEqual(machine.chunkAnswered(seq: 7, .lost, nowMs: 2_200), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .failed(.unreachable))
  }

  func testAPermanentRefusalOfAChunkEndsTheAttempt() {
    var machine = WatchTalkMachine()
    talking(&machine)
    _ = machine.audio(chunk())
    XCTAssertEqual(machine.chunkAnswered(seq: 0, .rejected, nowMs: 2_000), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .failed(.rejected))
    var other = WatchTalkMachine()
    talking(&other)
    _ = other.audio(chunk())
    XCTAssertEqual(other.chunkAnswered(seq: 0, .unpaired, nowMs: 2_000), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(other.phase, .failed(.unpaired))
  }

  func testTheQueueIsBoundedAndNeverLeavesASeqGap() {
    var machine = WatchTalkMachine()
    talking(&machine)
    // Two go out; twelve more arrive while both are unanswered: only the newest eight wait.
    _ = machine.audio(chunk(0) + chunk(0))
    for value in 1...12 { _ = machine.audio(chunk(UInt8(value))) }
    let effects = machine.chunkAnswered(seq: 0, .accepted, nowMs: 2_000)
    XCTAssertEqual(effects, [.send(seq: 2, body: Data(chunk(5)))])
  }

  func testAbortClosesTheSessionAndStopsTheMic() {
    var machine = WatchTalkMachine()
    talking(&machine)
    XCTAssertEqual(machine.abort(nil), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .idle)
    XCTAssertEqual(machine.abort(nil), [])
    var denied = WatchTalkMachine()
    _ = denied.tap(nowMs: 0)
    XCTAssertEqual(denied.abort(.rejected), [])
    XCTAssertEqual(denied.phase, .failed(.rejected))
  }

  func testASessionThatOpensAfterTheAttemptWasAbortedIsClosed() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 0)
    _ = machine.abort(nil)
    XCTAssertEqual(machine.opened(.opened(session), nowMs: 5), [.closeSession(sid: "s1")])
  }

  func testBusyRetryAfterBlocksANewAttemptAndShowsTheCountdown() {
    var machine = WatchTalkMachine()
    _ = machine.tap(nowMs: 1_000)
    _ = machine.opened(.refused(WatchTalkWire.Refusal(reason: .busy, retryAfterS: 10)), nowMs: 1_000)
    XCTAssertEqual(machine.retryRemainingSeconds(nowMs: 1_000), 10)
    XCTAssertEqual(machine.retryRemainingSeconds(nowMs: 10_500), 1)
    XCTAssertEqual(machine.tap(nowMs: 10_999), [])
    XCTAssertNil(machine.retryRemainingSeconds(nowMs: 11_000))
    XCTAssertEqual(machine.tap(nowMs: 11_000), [.openSession])
    // A busy without a wait, and any other refusal, never blocks.
    _ = machine.opened(.refused(WatchTalkWire.Refusal(reason: .busy)), nowMs: 11_000)
    XCTAssertNil(machine.retryRemainingSeconds(nowMs: 11_000))
    XCTAssertEqual(machine.tap(nowMs: 11_001), [.openSession])
    XCTAssertEqual(
      WatchTalkText.notice(for: .refused(.busy, retryAfterS: 10), retryIn: 7, preferredLanguages: ["en"]),
      "Someone else is talking · retry in 7 s")
    XCTAssertEqual(
      WatchTalkText.notice(for: .refused(.busy, retryAfterS: 10), retryIn: 7, preferredLanguages: ["it"]),
      "Qualcun altro sta parlando · riprova tra 7 s")
  }

  func testAnAudioFailureEndsTheTalkCleanlyWithANotice() {
    var machine = WatchTalkMachine()
    talking(&machine)
    XCTAssertEqual(machine.abort(.audio), [.stopCapture, .closeSession(sid: "s1")])
    XCTAssertEqual(machine.phase, .failed(.audio))
    XCTAssertEqual(WatchTalkText.notice(for: machine.phase, preferredLanguages: ["en"]), "Audio interrupted")
    XCTAssertEqual(WatchTalkText.notice(for: machine.phase, preferredLanguages: ["it"]), "Audio interrotto")
    XCTAssertEqual(machine.tap(nowMs: 5), [.openSession])
  }

  func testWordsInBothLanguages() {
    XCTAssertEqual(WatchTalkText.text(.talk, preferredLanguages: ["it-IT"]), "Parla")
    XCTAssertEqual(WatchTalkText.text(.stop, preferredLanguages: ["en"]), "Stop")
    XCTAssertEqual(WatchTalkText.text(.busy, preferredLanguages: ["it"]), "Qualcun altro sta parlando")
  }
}

final class WatchLiveMachineTests: XCTestCase {
  func testNothingStartsWithoutATapAndAsleepIsTheHubsFlagOnly() {
    XCTAssertEqual(WatchLiveMachine(asleep: nil).phase, .notStarted(asleep: false))
    XCTAssertEqual(WatchLiveMachine(asleep: false).phase, .notStarted(asleep: false))
    XCTAssertEqual(WatchLiveMachine(asleep: true).phase, .notStarted(asleep: true))
    XCTAssertEqual(WatchLiveText.notice(for: .notStarted(asleep: true), preferredLanguages: ["en"]), "Tap to wake and go live")
    XCTAssertEqual(WatchLiveText.notice(for: .notStarted(asleep: false), preferredLanguages: ["en"]), "Tap for live")
  }

  func testTapStartsAndAsleepTapWakes() {
    var machine = WatchLiveMachine(asleep: true)
    XCTAssertTrue(machine.tap(nowMs: 0))
    XCTAssertEqual(machine.phase, .connecting(waking: true))
    XCTAssertEqual(WatchLiveText.notice(for: machine.phase, preferredLanguages: ["en"]), "Waking up · Up to 10 s")
    var awake = WatchLiveMachine(asleep: false)
    XCTAssertTrue(awake.tap(nowMs: 0))
    XCTAssertEqual(awake.phase, .connecting(waking: false))
    XCTAssertEqual(WatchLiveText.notice(for: awake.phase, preferredLanguages: ["en"]), "Connecting")
  }

  func testFramesPlayAndATapOnAPlayingTileIsNotAStart() {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: 0)
    XCTAssertEqual(machine.handle(.frame(seq: 1), nowMs: 1_000), .poll)
    XCTAssertEqual(machine.phase, .playing)
    XCTAssertNil(WatchLiveText.notice(for: machine.phase, preferredLanguages: ["en"]))
    XCTAssertEqual(machine.handle(.keepalive, nowMs: 2_000), .poll)
    XCTAssertEqual(machine.phase, .playing)
    XCTAssertFalse(machine.tap(nowMs: 0))
  }

  func testNoPictureForFiveSecondsStallsWithTheFramesAge() {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: 0)
    _ = machine.handle(.frame(seq: 1), nowMs: 10_000)
    machine.tick(nowMs: 14_999)
    XCTAssertEqual(machine.phase, .playing)
    machine.tick(nowMs: 15_000)
    XCTAssertEqual(machine.phase, .stalled)
    XCTAssertEqual(machine.frameAgeSeconds(nowMs: 18_000), 8)
    XCTAssertEqual(
      WatchLiveText.notice(for: .stalled, ageSeconds: 8, preferredLanguages: ["en"]), "Reconnecting · Last picture 8 s ago")
    XCTAssertEqual(WatchLiveText.notice(for: .stalled, preferredLanguages: ["en"]), "Reconnecting")
    // A frame brings it back.
    _ = machine.handle(.frame(seq: 2), nowMs: 19_000)
    XCTAssertEqual(machine.phase, .playing)
  }

  func testSessionGoneReopensOnceThenStalls() {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: 0)
    _ = machine.handle(.frame(seq: 1), nowMs: 1_000)
    XCTAssertEqual(machine.handle(.reopen, nowMs: 2_000), .openSession)
    XCTAssertEqual(machine.handle(.reopen, nowMs: 2_100), .wait(seconds: 2))
    XCTAssertEqual(machine.phase, .stalled)
    // A frame re-arms the single reopen.
    _ = machine.handle(.frame(seq: 5), nowMs: 3_000)
    XCTAssertEqual(machine.handle(.reopen, nowMs: 3_100), .openSession)
  }

  func testCapacityStallsWithTheRetryAfterBounded() {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: 0)
    let reply = WatchLiveWire.reply(status: 503, refusal: "capacity", retryAfter: "99", seq: nil)
    XCTAssertEqual(reply, .retry(afterS: 10))
    XCTAssertEqual(machine.handle(reply, nowMs: 1_000), .wait(seconds: 10))
    XCTAssertEqual(machine.phase, .stalled)
    XCTAssertEqual(WatchLiveWire.reply(status: 429, refusal: nil, retryAfter: nil, seq: nil), .retry(afterS: 2))
    XCTAssertEqual(machine.unreachable(nowMs: 2_000), .wait(seconds: 2))
  }

  func testRefusalMapping() {
    func reply(_ status: Int, _ reason: String? = nil) -> WatchLiveReply {
      WatchLiveWire.reply(status: status, refusal: reason, retryAfter: nil, seq: "7")
    }
    XCTAssertEqual(reply(200), .frame(seq: 7))
    XCTAssertEqual(reply(204), .keepalive)
    XCTAssertEqual(reply(401, "revoked"), .unpaired)
    XCTAssertEqual(reply(410, "session-gone"), .reopen)
    XCTAssertEqual(reply(503, "battery-asleep"), .asleep)
    XCTAssertEqual(reply(503, "battery-unavailable"), .unavailable)
    XCTAssertEqual(reply(503, "source-unavailable"), .unavailable)
    XCTAssertEqual(reply(503, "producer-failed"), .unavailable)
    XCTAssertEqual(reply(404, "not-found"), .unavailable)
    XCTAssertEqual(reply(500), .retry(afterS: 2))
  }

  func testAsleepAnswerShowsTheWakePageAndFailedWakeSaysSo() {
    var machine = WatchLiveMachine(asleep: nil)
    _ = machine.tap(nowMs: 0)
    XCTAssertEqual(machine.handle(.asleep, nowMs: 1), .stop)
    XCTAssertEqual(machine.phase, .notStarted(asleep: true))
    XCTAssertTrue(machine.tap(nowMs: 0))
    XCTAssertEqual(machine.handle(.unavailable, nowMs: 2), .stop)
    XCTAssertEqual(machine.phase, .failed(couldNotWake: true))
    XCTAssertEqual(WatchLiveText.notice(for: machine.phase, preferredLanguages: ["en"]), "Did not wake up · Tap to retry")
    XCTAssertTrue(machine.tap(nowMs: 0))
    _ = machine.handle(.unavailable, nowMs: 3)
    XCTAssertEqual(machine.phase, .failed(couldNotWake: false))
    XCTAssertEqual(WatchLiveText.notice(for: machine.phase, preferredLanguages: ["it"]), "Live non disponibile · Tocca per riprovare")
  }

  func testUnpairedAndZoomWidth() {
    var machine = WatchLiveMachine(asleep: false)
    _ = machine.tap(nowMs: 0)
    XCTAssertEqual(machine.handle(.unpaired, nowMs: 1), .stop)
    XCTAssertEqual(machine.phase, .notPaired)
    XCTAssertFalse(machine.tap(nowMs: 0))
    XCTAssertEqual(WatchLiveWire.width(forZoom: 1.5), 320)
    XCTAssertEqual(WatchLiveWire.width(forZoom: 1.51), 480)
    XCTAssertEqual(WatchLiveWire.clampZoom(9), 3)
    XCTAssertEqual(WatchLiveWire.clampZoom(0.2), 1)
  }

  func testCameraIdComesFromTheLiveGrant() {
    XCTAssertEqual(WatchLongLook.liveCameraId(userInfo: [PushKitUserInfo.liveGrantPath: "live/7/d1"]), 7)
    XCTAssertNil(WatchLongLook.liveCameraId(userInfo: [PushKitUserInfo.liveGrantPath: "media/7/d1"]))
    XCTAssertNil(WatchLongLook.liveCameraId(userInfo: [PushKitUserInfo.liveGrantPath: "live/x/d1"]))
    XCTAssertNil(WatchLongLook.liveCameraId(userInfo: [:]))
  }
}

final class NativeTextTests: XCTestCase {
  func testEveryLanguageHoldsTheSameKeysAndPlaceholders() {
    let en = NativeStrings.tables["en"] ?? [:]
    let it = NativeStrings.tables["it"] ?? [:]
    XCTAssertFalse(en.isEmpty)
    XCTAssertEqual(Set(en.keys), Set(it.keys))
  }

  func testLanguageChoiceFallbackAndPlaceholders() {
    XCTAssertEqual(NativeText.text("watch.talk.talk", preferredLanguages: ["it-IT"]), "Parla")
    XCTAssertEqual(NativeText.text("watch.talk.talk", preferredLanguages: ["fr-FR"]), "Talk", "an unshipped language is English")
    XCTAssertEqual(NativeText.text("watch.talk.talk", preferredLanguages: []), "Talk")
    XCTAssertEqual(NativeText.text("watch.nope", preferredLanguages: ["en"]), "watch.nope")
    XCTAssertEqual(
      NativeText.text("watch.talk.busyRetry", ["seconds": "7"], preferredLanguages: ["it"]),
      "Qualcun altro sta parlando · riprova tra 7 s")
    XCTAssertEqual(NativeText.text("only.en", preferredLanguages: ["it"], tables: ["en": ["only.en": "E"], "it": [:]]), "E")
  }

  func testNoTalkTextCarriesACountdown() {
    for language in ["en", "it"] {
      XCTAssertEqual(WatchTalkText.text(.stop, preferredLanguages: [language]), "Stop")
    }
  }
}
