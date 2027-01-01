import LiveCallCore
import LivePictureCore
import LivePictureTrial
import XCTest

func unit(_ seq: Int, _ timeMs: Int, key: Bool = false, run: Int = 1, epoch: Int = 1, burst: Bool = false, jump: Bool = false, bytes: Int = 8) -> PictureUnit {
  PictureUnit(
    seq: seq, timeMs: timeMs, run: run, epoch: epoch, isKeyframe: key, isAfterJump: jump, isBurst: burst,
    payload: TrialWire.unit([Data(repeating: UInt8(truncatingIfNeeded: seq), count: bytes)]))
}

let configA = PictureConfig(codec: .h264, width: 1280, height: 720, codecString: "avc1.4d001f", parameterSets: [Data([0x67, 1, 2]), Data([0x68, 3])])
let configB = PictureConfig(codec: .h265, width: 640, height: 360, codecString: "hvc1.1.6.L93.B0", parameterSets: [Data([0x40, 1]), Data([0x42, 1]), Data([0x44, 1])])

final class ConfigTests: XCTestCase {
  func testAConfigIsReadAsTheHubWritesIt() {
    XCTAssertEqual(try PictureConfig.read(TrialWire.config(configA)).get(), configA)
    XCTAssertEqual(try PictureConfig.read(TrialWire.config(configB) + Data([9, 9])).get(), configB, "what follows is a later addition")
  }

  func testAConfigThatIsNotOneIsRefusedAndNeverTraps() {
    let whole = TrialWire.config(configA)
    for length in 0..<whole.count { XCTAssertThrowsError(try PictureConfig.read(whole.prefix(length)).get(), "\(length) bytes") }
    var other = [UInt8](whole)
    other[0] = 3
    XCTAssertEqual(PictureConfig.read(Data(other)), .failure(.unknownCodec))
    other[0] = 1
    other[7] = 0
    XCTAssertEqual(PictureConfig.read(Data(other)), .failure(.malformed))
  }

  func testTheSameBytesAreTheSameConfig() {
    XCTAssertEqual(try PictureConfig.read(TrialWire.config(configA)).get(), try PictureConfig.read(TrialWire.config(configA)).get())
    let other = PictureConfig(codec: .h264, width: 1280, height: 720, codecString: "avc1.4d001f", parameterSets: [Data([0x67, 1, 3]), Data([0x68, 3])])
    XCTAssertNotEqual(configA, other)
  }

  func testWhatTheDeviceDecodes() {
    XCTAssertTrue(CodecRule(decodesH265: false).decodes("avc1.640028"))
    XCTAssertFalse(CodecRule(decodesH265: false).decodes("hvc1.1.6.L93.B0"))
    XCTAssertTrue(CodecRule(decodesH265: true).decodes("hev1.1.6.L93.B0"))
    XCTAssertFalse(CodecRule(decodesH265: true).decodes("av01.0.04M.08"))
  }

  func testAPictureIsWellFormedOnlyWhenEveryLengthFits() {
    XCTAssertTrue(PictureUnit.isWellFormed(TrialWire.unit([Data([1, 2]), Data([3])])))
    XCTAssertFalse(PictureUnit.isWellFormed(Data([0, 0, 0, 5, 1, 2])))
    XCTAssertFalse(PictureUnit.isWellFormed(Data([0, 0, 0, 0])))
    XCTAssertFalse(PictureUnit.isWellFormed(Data([0, 0, 0, 1, 7, 0, 0])))
  }

  func testThePictureMessagesAreWhatTheHubReads() {
    let ask = WatchAsk(stream: 2, camera: 7, intent: .glance, profile: .auto, answers: CodecAnswers(yes: ["avc1.4d001f"], no: ["hvc1.1.6.L93.B0"]), wantsSound: true)
    XCTAssertEqual(
      PageMessage.watch(ask).text,
      #"{"t":"open","stream":2,"camera":7,"start":{"kind":"live","intent":"glance"},"profile":"auto","accept":{"yes":["avc1.4d001f"],"no":["hvc1.1.6.L93.B0"]},"audio":true,"talk":false,"pictures":true}"#)
    XCTAssertEqual(PageMessage.ack(stream: 2, seq: 9, bufferMs: 120).text, #"{"t":"ack","stream":2,"seq":9,"bufferMs":120}"#)
    XCTAssertEqual(PageMessage.setProfile(stream: 2, profile: .mid).text, #"{"t":"setProfile","stream":2,"profile":"mid"}"#)
    XCTAssertEqual(PageMessage.accept(stream: 2, answers: CodecAnswers(yes: ["a\"b"])).text, #"{"t":"accept","stream":2,"yes":["a\"b"],"no":[]}"#)
    XCTAssertEqual(PageMessage.setAudio(stream: 2, isOn: false).text, #"{"t":"setAudio","stream":2,"on":false}"#)
    XCTAssertEqual(PageMessage.keyframe(stream: 2).text, #"{"t":"keyframe","stream":2}"#)
  }
}

final class PieceTests: XCTestCase {
  private func take(_ assembly: inout PieceAssembly, _ message: Data) -> PieceOutcome {
    guard case .success(let read) = MediaWire.read(message) else { return .refused(.malformed) }
    return assembly.take(read.header, read.payload)
  }

  func testAPictureInPiecesComesBackWhole() {
    var assembly = PieceAssembly()
    let payload = Data((0..<1000).map { UInt8(truncatingIfNeeded: $0) })
    let messages = TrialWire.messages(.init(kind: .videoUnit, flags: TrialWire.keyframe | TrialWire.burst, seq: 5, timeMs: 40, epoch: 3, run: 2), payload, pieceBytes: 320)
    XCTAssertEqual(messages.count, 4)
    for message in messages.dropLast() { XCTAssertEqual(take(&assembly, message), .pending) }
    XCTAssertEqual(assembly.waitingBytes, 900)
    let expected = PictureUnit(seq: 5, timeMs: 40, run: 2, epoch: 3, isKeyframe: true, isAfterJump: false, isBurst: true, payload: payload)
    XCTAssertEqual(take(&assembly, messages[3]), .whole(expected))
    XCTAssertEqual(assembly.waitingBytes, 0)
  }

  func testANewerPictureEndsAnUnfinishedOneWhoseLatePiecesAreRefused() {
    var assembly = PieceAssembly()
    let old = TrialWire.messages(.init(kind: .videoUnit, seq: 5, timeMs: 40), Data(repeating: 1, count: 600), pieceBytes: 320)
    XCTAssertEqual(take(&assembly, old[0]), .pending)
    let new = TrialWire.messages(.init(kind: .videoUnit, seq: 6, timeMs: 80), Data(repeating: 2, count: 10))
    XCTAssertEqual(take(&assembly, new[0]), .whole(PictureUnit(seq: 6, timeMs: 80, run: 1, epoch: 1, isKeyframe: false, isAfterJump: false, isBurst: false, payload: Data(repeating: 2, count: 10))))
    XCTAssertEqual(take(&assembly, old[1]), .refused(.outOfOrder))
    XCTAssertEqual(take(&assembly, new[0]), .refused(.outOfOrder), "a picture is taken once")
  }

  func testAPieceOfAnotherRunRefusesItsWholePicture() {
    var assembly = PieceAssembly()
    let first = TrialWire.messages(.init(kind: .videoUnit, seq: 5, timeMs: 40, run: 1), Data(repeating: 1, count: 900), pieceBytes: 320)
    let other = TrialWire.messages(.init(kind: .videoUnit, seq: 5, timeMs: 40, run: 2), Data(repeating: 1, count: 900), pieceBytes: 320)
    XCTAssertEqual(take(&assembly, first[0]), .pending)
    XCTAssertEqual(take(&assembly, other[1]), .refused(.malformed))
    XCTAssertEqual(take(&assembly, first[2]), .refused(.malformed), "the rest of it too")
    XCTAssertEqual(assembly.waitingBytes, 0)
  }

  func testAPictureOverItsLargestSizeIsRefusedAndHoldsNothing() {
    var assembly = PieceAssembly()
    let room = LiveProtocol.messageMaxBytes - LiveProtocol.headerBytes
    let messages = TrialWire.messages(.init(kind: .videoUnit, seq: 1, timeMs: 0), Data(count: PieceAssembly.unitMaxBytes + room))
    var outcomes = Set<String>()
    for message in messages { outcomes.insert("\(take(&assembly, message))") }
    XCTAssertEqual(outcomes, ["pending", "refused(LivePictureCore.PieceRefusal.tooLarge)"])
    XCTAssertEqual(assembly.waitingBytes, 0)
  }
}

final class GateTests: XCTestCase {
  func testNothingPassesBeforeAKeyframeAndItsConfig() {
    var gate = PictureGate()
    XCTAssertEqual(gate.unit(unit(1, 0)), .failure(.waitsForKeyframe))
    XCTAssertEqual(gate.unit(unit(2, 40, key: true)), .failure(.noConfig))
    gate.config(configA, epoch: 1)
    XCTAssertEqual(gate.unit(unit(3, 80)), .failure(.waitsForKeyframe))
    XCTAssertEqual(gate.unit(unit(4, 120, key: true)), .success([.configure(configA), .decode(unit(4, 120, key: true))]))
    XCTAssertEqual(gate.unit(unit(5, 160)), .success([.decode(unit(5, 160))]))
  }

  func testTheConfigOfANewRunIsNothingNewWhenItsBytesAreTheSame() {
    var gate = PictureGate()
    gate.config(configA, epoch: 1)
    _ = gate.unit(unit(1, 0, key: true))
    gate.config(configA, epoch: 2)
    XCTAssertEqual(gate.unit(unit(2, 40, run: 2, epoch: 2)), .failure(.waitsForKeyframe), "a new run starts at a keyframe")
    XCTAssertEqual(gate.unit(unit(3, 80, key: true, run: 2, epoch: 2)), .success([.decode(unit(3, 80, key: true, run: 2, epoch: 2))]))
  }

  func testAnotherConfigIsGivenOnlyAtAKeyframe() {
    var gate = PictureGate()
    gate.config(configA, epoch: 1)
    _ = gate.unit(unit(1, 0, key: true))
    gate.config(configB, epoch: 2)
    XCTAssertEqual(gate.unit(unit(2, 40)), .success([.decode(unit(2, 40))]), "the old stream goes on until its end")
    XCTAssertEqual(gate.unit(unit(3, 80, epoch: 2)), .failure(.waitsForKeyframe), "a picture of the new one cannot be decoded with the old")
    XCTAssertEqual(gate.unit(unit(4, 120, key: true, epoch: 2)), .success([.configure(configB), .decode(unit(4, 120, key: true, epoch: 2))]))
    XCTAssertEqual(gate.given, configB)
  }

  func testALostDecoderIsBuiltAgainAtTheNextKeyframe() {
    var gate = PictureGate()
    gate.config(configA, epoch: 1)
    _ = gate.unit(unit(1, 0, key: true))
    gate.decoderLost()
    XCTAssertEqual(gate.unit(unit(2, 40)), .failure(.waitsForKeyframe))
    XCTAssertEqual(gate.unit(unit(3, 80, key: true)), .success([.configure(configA), .decode(unit(3, 80, key: true))]))
  }

  func testAJumpAnOlderRunAndABrokenPictureDoNotReachTheDecoder() {
    var gate = PictureGate()
    gate.config(configA, epoch: 1)
    _ = gate.unit(unit(1, 0, key: true, run: 5))
    XCTAssertEqual(gate.unit(unit(2, 40, run: 4)), .failure(.oldRun))
    XCTAssertEqual(gate.unit(unit(3, 80, run: 5, jump: true)), .failure(.waitsForKeyframe))
    _ = gate.unit(unit(4, 120, key: true, run: 5))
    let broken = PictureUnit(seq: 5, timeMs: 160, run: 5, epoch: 1, isKeyframe: false, isAfterJump: false, isBurst: false, payload: Data([0, 0, 0, 9, 1]))
    XCTAssertEqual(gate.unit(broken), .failure(.malformed))
    XCTAssertEqual(gate.unit(unit(6, 200, run: 5)), .failure(.waitsForKeyframe), "after a hole nothing can be decoded")
  }
}

final class ClockTests: XCTestCase {
  func testAPictureIsShownATargetAfterItCouldHaveBeen() {
    var clock = PictureClock()
    XCTAssertEqual(clock.place(unit(1, 5000), now: 1000).placement, .show(atMs: 1000 + PictureClock.targetMs))
    XCTAssertEqual(clock.place(unit(2, 5040), now: 1090).placement, .show(atMs: 1040 + PictureClock.targetMs), "by its own time, not its arrival")
    XCTAssertEqual(clock.soundAt(timeMs: 5020, now: 1090), 1020 + PictureClock.targetMs, "the sound has the same offset")
  }

  func testALatePictureIsDecodedAndNotShownAndALongerWayMovesTheTimeline() {
    var clock = PictureClock()
    _ = clock.place(unit(1, 0), now: 1000)
    XCTAssertEqual(clock.place(unit(2, 40), now: 1400).placement, .decodeOnly)
    XCTAssertEqual(clock.place(unit(3, 80), now: 1500).placement, .decodeOnly)
    let moved = clock.place(unit(4, 120), now: 1600)
    XCTAssertEqual(moved.placement, .show(atMs: 1600 + PictureClock.targetMs))
    XCTAssertEqual(moved.skipMs, 0)
    XCTAssertEqual(clock.moves, 1)
    XCTAssertEqual(clock.place(unit(5, 160), now: 1640).placement, .show(atMs: 1640 + PictureClock.targetMs))
  }

  func testOneLatePictureDoesNotMoveTheTimeline() {
    var clock = PictureClock()
    _ = clock.place(unit(1, 0), now: 1000)
    XCTAssertEqual(clock.place(unit(2, 40), now: 1400).placement, .decodeOnly)
    XCTAssertEqual(clock.place(unit(3, 400), now: 1410).placement, .show(atMs: 1400 + PictureClock.targetMs))
    XCTAssertEqual(clock.place(unit(4, 440), now: 1900).placement, .decodeOnly, "the lateness is counted anew")
    XCTAssertEqual(clock.moves, 0)
  }

  /// The layer already holds pictures for the moments between: a picture placed before them would be shown among them.
  func testPicturesFarAheadSkipTheTimelineForwardAndAreNeverPlacedEarlier() {
    var clock = PictureClock()
    let first = clock.place(unit(1, 0), now: 1000)
    XCTAssertEqual(clock.place(unit(2, 300), now: 1040).placement, .show(atMs: 1420))
    let far = clock.place(unit(3, 2000), now: 1040)
    XCTAssertEqual(far.placement, .show(atMs: 3120), "where it always belonged")
    XCTAssertEqual(far.skipMs, 2080 - PictureClock.targetMs, "and the timeline goes there")
    let next = clock.place(unit(4, 2040), now: 1080 + far.skipMs)
    XCTAssertEqual(next.placement, .show(atMs: 3160))
    XCTAssertEqual(next.skipMs, 0, "no second skip")
    XCTAssertEqual(first.skipMs, 0)
  }

  func testABurstIsOnlyDecodedAndSetsNoTimeline() {
    var clock = PictureClock()
    XCTAssertEqual(clock.place(unit(1, 0, key: true, burst: true), now: 1000).placement, .decodeOnly)
    XCTAssertNil(clock.soundAt(timeMs: 0, now: 1000))
    XCTAssertEqual(clock.place(unit(2, 900), now: 1001).placement, .show(atMs: 1001 + PictureClock.targetMs))
  }

  func testANewRunIsANewTimeline() {
    var clock = PictureClock()
    _ = clock.place(unit(1, 90_000), now: 1000)
    XCTAssertEqual(clock.place(unit(2, 10, run: 2), now: 1040).placement, .show(atMs: 1040 + PictureClock.targetMs))
    XCTAssertEqual(clock.moves, 0, "not a sign of an uneven way")
  }

  func testWhichPictureIsOnTheScreen() {
    var track = PresentedTrack()
    track.placed(atMs: 100, timeMs: 0, run: 1)
    track.placed(atMs: 140, timeMs: 40, run: 1)
    track.placed(atMs: 180, timeMs: 80, run: 1)
    XCTAssertFalse(track.advance(now: 99))
    XCTAssertNil(track.shown)
    XCTAssertTrue(track.advance(now: 150))
    XCTAssertEqual(track.shown?.timeMs, 40)
    XCTAssertFalse(track.advance(now: 170))
    XCTAssertEqual(track.nextAtMs, 180)
    XCTAssertEqual(track.newestAtMs, 180)
  }

  func testTheMomentOfAPictureIsWhatTheHubSaysOfItsRun() {
    var moments = RunMoments()
    XCTAssertNil(moments.moment(timeMs: 500, run: 1))
    moments.told(run: 1, atMs: 1_700_000_000_000, rate: 1, ptsBase: 400)
    XCTAssertEqual(moments.moment(timeMs: 500, run: 1), 1_700_000_000_100)
    moments.told(run: 2, atMs: 1_600_000_000_000, rate: 2, ptsBase: 0)
    XCTAssertEqual(moments.moment(timeMs: 500, run: 2), 1_600_000_001_000)
    XCTAssertNil(moments.moment(timeMs: 500, run: 3))
  }

  func testAPictureIsConfirmedByTimeOrByBytes() {
    var pace = AckPace()
    XCTAssertTrue(pace.isDue(now: 0, size: 10))
    XCTAssertFalse(pace.isDue(now: 100, size: 10))
    XCTAssertTrue(pace.isDue(now: 250, size: 10))
    XCTAssertFalse(pace.isDue(now: 260, size: 200 * 1024))
    XCTAssertTrue(pace.isDue(now: 270, size: 60 * 1024))
  }

  func testABacklogThatRunsOverIsThrownAwayWhole() {
    var backlog = PictureBacklog<Int>()
    XCTAssertTrue(backlog.add(1, bytes: 5 * 1024 * 1024))
    XCTAssertTrue(backlog.add(2, bytes: 1024))
    XCTAssertEqual(backlog.next(), 1)
    XCTAssertEqual(backlog.bytes, 1024)
    XCTAssertTrue(backlog.add(3, bytes: 7 * 1024 * 1024))
    XCTAssertFalse(backlog.add(4, bytes: 2 * 1024 * 1024))
    XCTAssertTrue(backlog.isEmpty)
    XCTAssertEqual(backlog.bytes, 0)
    for item in 0..<PictureBacklog<Int>.itemsMax { XCTAssertTrue(backlog.add(item, bytes: 1)) }
    XCTAssertFalse(backlog.add(0, bytes: 1))
  }

  func testTheDialsAfterALostCarrierAreCounted() {
    XCTAssertEqual(RetryPace.waitMs(attempt: 0), 300)
    XCTAssertEqual(RetryPace.waitMs(attempt: 4), 4000)
    XCTAssertNil(RetryPace.waitMs(attempt: 5))
  }
}
