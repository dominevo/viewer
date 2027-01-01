import LiveCallCore
import LivePictureCore
import LivePictureTrial
import XCTest

let welcome = #"{"t":"welcome","limits":{"streams":4},"features":["auto","sound"]}"#
func opened(_ stream: Int, audio: Bool = true) -> String {
  #"{"t":"opened","stream":\#(stream),"profiles":["high","low"],"served":"low","codecPath":"as-is","reduced":null,"audio":\#(audio),"talk":false,"recorded":false}"#
}
let served = ServedPicture(served: "low", codecPath: "as-is", reduced: nil, profiles: ["high", "low"], autoStep: nil)

/// A line with what it was told and what it answered.
struct Bench {
  var line: PictureLine
  var seq = 0

  init(quality: PictureQuality = .auto, sound: Bool = false, h265: Bool = true) {
    line = PictureLine(ask: PictureAsk(camera: 7, quality: quality, wantsSound: sound, rule: CodecRule(decodesH265: h265), intent: .play))
  }

  /// Greeted and opened, with the config of the first run.
  mutating func open(now: Int = 0) {
    _ = line.carrierOpened(now: now)
    _ = line.text(welcome, now: now)
    _ = line.text(opened(1), now: now)
    _ = config(configA, now: now)
  }

  mutating func config(_ config: PictureConfig, epoch: Int = 1, run: Int = 1, stream: Int = 1, now: Int) -> [PictureEffect] {
    seq += 1
    let head = TrialWire.Head(kind: .videoConfig, seq: seq, timeMs: 0, epoch: epoch, run: run, stream: stream)
    return line.bytes(TrialWire.messages(head, TrialWire.config(config))[0], now: now)
  }

  mutating func picture(_ timeMs: Int, flags: UInt8 = 0, epoch: Int = 1, run: Int = 1, stream: Int = 1, bytes: Int = 8, now: Int) -> [PictureEffect] {
    seq += 1
    let head = TrialWire.Head(kind: .videoUnit, flags: flags, seq: seq, timeMs: timeMs, epoch: epoch, run: run, stream: stream)
    return TrialWire.messages(head, TrialWire.unit([Data(repeating: 1, count: bytes)])).flatMap { line.bytes($0, now: now) }
  }
}

func sent(_ effects: [PictureEffect]) -> [PageMessage] {
  effects.compactMap { if case .send(let message) = $0 { return message } else { return nil } }
}

func events(_ effects: [PictureEffect]) -> [PictureEvent] {
  effects.compactMap { if case .event(let event) = $0 { return event } else { return nil } }
}

func shownAt(_ effects: [PictureEffect]) -> [Int?] {
  effects.compactMap { if case .picture(_, let at) = $0 { return .some(at) } else { return nil } }
}

final class WordTests: XCTestCase {
  func testTheWordsOfAPictureAreRead() {
    XCTAssertEqual(PictureWord.read(welcome), .welcome)
    XCTAssertEqual(PictureWord.read(opened(3)), .opened(stream: 3, served: served, hasSound: true, unaskedCodec: nil))
    XCTAssertEqual(
      PictureWord.read(#"{"t":"profile","stream":3,"served":"high","codecPath":"converted","reduced":"link-slow","auto":{"step":"mid","why":"codec-unasked","codec":"hvc1.1.6.L93.B0"}}"#),
      .profile(stream: 3, served: ServedPicture(served: "high", codecPath: "converted", reduced: "link-slow", profiles: [], autoStep: "mid"), unaskedCodec: "hvc1.1.6.L93.B0"))
    XCTAssertEqual(PictureWord.read(#"{"t":"run","stream":3,"run":2,"source":"live","atMs":1700000000000,"rate":1,"ptsBase":90}"#), .run(stream: 3, run: 2, atMs: 1_700_000_000_000, rate: 1, ptsBase: 90))
    XCTAssertEqual(PictureWord.read(#"{"t":"refused","stream":3,"command":"open","reason":"codec-unasked","fallback":false,"codec":"avc1.640028"}"#), .refused(stream: 3, command: "open", reason: "codec-unasked", codec: "avc1.640028"))
    XCTAssertEqual(PictureWord.read(#"{"t":"ended","stream":3,"reason":"source-lost","fallback":false}"#), .ended(stream: 3, reason: "source-lost", fallback: false))
    XCTAssertEqual(PictureWord.read(#"{"t":"drop","stream":3,"pictures":4,"durationMs":160}"#), .drop(stream: 3, pictures: 4))
    XCTAssertEqual(PictureWord.read(#"{"t":"audio","stream":3,"on":false,"reason":"no-track"}"#), .audio(stream: 3, isOn: false, reason: "no-track"))
  }

  func testWhatIsNotAWordOfTheProtocolIsNotRead() {
    XCTAssertNil(PictureWord.read("[]"))
    XCTAssertNil(PictureWord.read(#"{"t":"later-version","stream":3}"#))
    XCTAssertNil(PictureWord.read(#"{"t":"state","stream":0,"state":"live"}"#))
    XCTAssertNil(PictureWord.read(#"{"t":"state","stream":true,"state":"live"}"#))
    XCTAssertNil(PictureWord.read(#"{"t":"ended","stream":3,"reason":"see https://example.com/x?ticket=1"}"#), "only a word can be shown and logged")
    XCTAssertNil(PictureWord.read(#"{"t":"run","stream":3,"run":2,"atMs":1,"rate":0,"ptsBase":90}"#))
    XCTAssertNil(PictureWord.read(String(repeating: "[", count: 200) + String(repeating: "]", count: 200)))
  }
}

final class LineTests: XCTestCase {
  func testItGreetsAndAsksForThePicturesOfTheCamera() {
    var bench = Bench(quality: .mid, sound: true)
    XCTAssertEqual(sent(bench.line.carrierOpened(now: 0)), [.hello])
    let ask = WatchAsk(stream: 1, camera: 7, intent: .play, profile: .mid, answers: CodecAnswers(), wantsSound: true)
    XCTAssertEqual(sent(bench.line.text(welcome, now: 10)), [.watch(ask)])
    XCTAssertEqual(events(bench.line.text(opened(1), now: 20)), [.quality(served), .state(.loading)])
    XCTAssertEqual(bench.line.text(opened(2), now: 20), [], "not its stream")
  }

  func testTheFirstKeyframeBuildsTheDecoderAndIsPlayingOnceItIsOnTheScreen() {
    var bench = Bench()
    bench.open()
    _ = bench.line.text(#"{"t":"run","stream":1,"run":1,"source":"live","atMs":1700000000000,"rate":1,"ptsBase":5000}"#, now: 0)
    XCTAssertEqual(shownAt(bench.picture(5000, now: 100)), [], "no picture before a keyframe")
    let first = bench.picture(5040, flags: TrialWire.keyframe, now: 140)
    XCTAssertEqual(first.filter { if case .configure = $0 { return true } else { return false } }, [.configure(configA)])
    XCTAssertEqual(events(first), [.aspect(width: 1280, height: 720)])
    XCTAssertEqual(shownAt(first), [140 + PictureClock.targetMs])
    XCTAssertEqual(bench.line.nextMs, 140 + PictureClock.targetMs)
    XCTAssertEqual(bench.line.tick(now: 200), [], "not on the screen yet")
    XCTAssertEqual(
      events(bench.line.tick(now: 260)),
      [.state(.playing), .presented(PresentedPicture(momentMs: 1_700_000_000_040, streamMs: 5040))])
    XCTAssertEqual(bench.line.tick(now: 300), [], "the same picture is told every 100 ms, not more often")
    XCTAssertEqual(events(bench.line.tick(now: 360)), [.presented(PresentedPicture(momentMs: 1_700_000_000_040, streamMs: 5040))])
  }

  func testABurstIsDecodedUnseenAndTheSameConfigOfTheNextRunBuildsNoDecoder() {
    var bench = Bench()
    bench.open()
    XCTAssertEqual(shownAt(bench.picture(0, flags: TrialWire.keyframe | TrialWire.burst, now: 100)), [nil])
    XCTAssertEqual(shownAt(bench.picture(40, flags: TrialWire.burst, now: 101)), [nil])
    XCTAssertEqual(shownAt(bench.picture(80, now: 102)), [102 + PictureClock.targetMs])
    _ = bench.config(configA, epoch: 2, run: 2, now: 500)
    let next = bench.picture(0, flags: TrialWire.keyframe, epoch: 2, run: 2, now: 510)
    XCTAssertEqual(next.filter { if case .configure = $0 { return true } else { return false } }, [])
    XCTAssertEqual(shownAt(next), [510 + PictureClock.targetMs])
  }

  func testPicturesAreConfirmedWithWhatWaitsHere() {
    var bench = Bench()
    bench.open()
    XCTAssertEqual(sent(bench.picture(0, flags: TrialWire.keyframe, now: 100)), [.ack(stream: 1, seq: 2, bufferMs: PictureClock.targetMs)])
    XCTAssertEqual(sent(bench.picture(40, now: 140)), [])
    XCTAssertEqual(sent(bench.picture(280, now: 380)), [.ack(stream: 1, seq: 4, bufferMs: PictureClock.targetMs)])
  }

  func testACodecTheDeviceWasNeverAskedAboutIsAnsweredAndAskedAgain() {
    var bench = Bench(h265: false)
    _ = bench.line.carrierOpened(now: 0)
    _ = bench.line.text(welcome, now: 0)
    let again = bench.line.text(#"{"t":"refused","stream":1,"command":"open","reason":"codec-unasked","fallback":false,"codec":"hvc1.1.6.L93.B0"}"#, now: 10)
    let ask = WatchAsk(stream: 2, camera: 7, intent: .play, profile: .auto, answers: CodecAnswers(no: ["hvc1.1.6.L93.B0"]), wantsSound: false)
    XCTAssertEqual(sent(again), [.watch(ask)])
    let over = bench.line.text(#"{"t":"refused","stream":2,"command":"open","reason":"codec-unsupported","fallback":true}"#, now: 20)
    XCTAssertEqual(events(over), [.state(.ended(.hub("codec-unsupported")))])
    XCTAssertTrue(bench.line.isOver)
  }

  func testAutomaticIsAnsweredOnTheOpenStream() {
    var bench = Bench()
    bench.open()
    let told = bench.line.text(#"{"t":"profile","stream":1,"served":"low","codecPath":"as-is","reduced":null,"auto":{"step":"low","why":"codec-unasked","codec":"hvc1.1.6.L93.B0"}}"#, now: 10)
    XCTAssertEqual(sent(told), [.accept(stream: 1, answers: CodecAnswers(yes: ["hvc1.1.6.L93.B0"]))])
    XCTAssertEqual(sent(bench.line.text(#"{"t":"profile","stream":1,"served":"low","codecPath":"as-is","reduced":null,"auto":{"step":"low","why":"codec-unasked","codec":"hvc1.1.6.L93.B0"}}"#, now: 20)), [], "answered once")
  }

  func testACameraThatGoesAwayIsAskedForAgainUnderAnotherNumber() {
    var bench = Bench()
    bench.open()
    _ = bench.picture(0, flags: TrialWire.keyframe, now: 100)
    _ = bench.line.tick(now: 300)
    let lost = bench.line.text(#"{"t":"ended","stream":1,"reason":"source-lost","fallback":false}"#, now: 1000)
    XCTAssertEqual(events(lost), [.state(.loading)])
    XCTAssertEqual(bench.line.nextMs, 2000)
    let ask = WatchAsk(stream: 2, camera: 7, intent: .glance, profile: .auto, answers: CodecAnswers(), wantsSound: false)
    XCTAssertEqual(sent(bench.line.tick(now: 2000)), [.watch(ask)])
    XCTAssertEqual(shownAt(bench.picture(40, stream: 1, now: 2010)), [], "the old stream is over")
    let ended = bench.line.text(#"{"t":"ended","stream":2,"reason":"failed","fallback":true}"#, now: 2100)
    XCTAssertEqual(events(ended), [.state(.ended(.hub("failed")))])
  }

  func testNoPictureForThreeSecondsIsAStallAndAsksForAKeyframe() {
    var bench = Bench()
    bench.open()
    _ = bench.picture(0, flags: TrialWire.keyframe, now: 100)
    _ = bench.line.tick(now: 300)
    XCTAssertEqual(events(bench.line.tick(now: 3000)).filter { if case .state = $0 { return true } else { return false } }, [])
    let stalled = bench.line.tick(now: 100 + PictureLine.stallMs)
    XCTAssertTrue(events(stalled).contains(.state(.stalled)))
    XCTAssertEqual(sent(stalled), [.keyframe(stream: 1)])
    _ = bench.picture(3100, now: 3200)
    XCTAssertTrue(events(bench.line.tick(now: 3400)).contains(.state(.playing)))
  }

  func testALostDecoderAsksForAKeyframeAndShowsNothingBeforeIt() {
    var bench = Bench()
    bench.open()
    _ = bench.picture(0, flags: TrialWire.keyframe, now: 100)
    XCTAssertEqual(sent(bench.line.decoderLost(now: 150)), [.keyframe(stream: 1)])
    XCTAssertEqual(sent(bench.line.decoderLost(now: 160)), [], "one request a second")
    XCTAssertEqual(shownAt(bench.picture(40, now: 170)), [])
    let again = bench.picture(80, flags: TrialWire.keyframe, now: 210)
    XCTAssertEqual(again.filter { if case .configure = $0 { return true } else { return false } }, [.configure(configA)])
  }

  func testSoundIsPlacedWithThePicturesAndOnlyWhenWanted() {
    var bench = Bench(sound: true)
    bench.open()
    let soundConfig = Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08])
    XCTAssertEqual(bench.line.bytes(TrialWire.messages(.init(kind: .audioConfig, seq: 90, timeMs: 0), soundConfig)[0], now: 50).count, 1)
    let frame = TrialWire.messages(.init(kind: .audioFrame, seq: 91, timeMs: 1020), Data([1, 2, 3]))[0]
    XCTAssertEqual(bench.line.bytes(frame, now: 90), [], "no picture has set the timeline yet")
    _ = bench.picture(1000, flags: TrialWire.keyframe, now: 100)
    XCTAssertEqual(bench.line.bytes(frame, now: 110), [.sound(Data([1, 2, 3]), atMs: 120 + PictureClock.targetMs)])
    XCTAssertEqual(bench.line.bytes(frame, now: 400), [], "its moment has passed")
    XCTAssertEqual(bench.line.setSound(false, now: 110), [.send(.setAudio(stream: 1, isOn: false)), .flushSound])
    XCTAssertEqual(bench.line.bytes(frame, now: 110), [])
  }

  /// After a line that stood still the sound on its way arrives at once, seconds old: it is left out, never played late.
  func testSoundWhoseMomentIsOverIsLeftOutAndStartsAgainWithTheFirstDueFrame() {
    var bench = Bench(sound: true)
    bench.open()
    let soundConfig = Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08])
    _ = bench.line.bytes(TrialWire.messages(.init(kind: .audioConfig, seq: 90, timeMs: 0), soundConfig)[0], now: 50)
    _ = bench.picture(1000, flags: TrialWire.keyframe, now: 100)
    let offsetMs = 100 + PictureClock.targetMs - 1000
    func heard(_ timeMs: Int, now: Int) -> [PictureEffect] {
      bench.line.bytes(TrialWire.messages(.init(kind: .audioFrame, seq: 91, timeMs: timeMs), Data([1]))[0], now: now)
    }
    XCTAssertEqual(heard(1020, now: 110), [.sound(Data([1]), atMs: 1020 + offsetMs)], "on time")
    // Five seconds of nothing, then all that was on its way.
    for timeMs in stride(from: 1040, through: 5700, by: 64) { XCTAssertEqual(heard(timeMs, now: 5000), [], "old: \(timeMs)") }
    XCTAssertEqual(heard(5000 - offsetMs - 1, now: 5000), [], "even one ms over is left out")
    XCTAssertEqual(heard(5000 - offsetMs, now: 5000), [.sound(Data([1]), atMs: 5000)], "the first due frame")
    XCTAssertEqual(heard(5064 - offsetMs, now: 5001), [.sound(Data([1]), atMs: 5064)])
  }

  /// Pictures that stay late move the timeline: the sound is then due where its picture is, and no earlier one is.
  func testAfterTheTimelineMovedSoundIsDueWithItsPictures() {
    var bench = Bench(sound: true)
    bench.open()
    let soundConfig = Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08])
    _ = bench.line.bytes(TrialWire.messages(.init(kind: .audioConfig, seq: 90, timeMs: 0), soundConfig)[0], now: 50)
    _ = bench.picture(1000, flags: TrialWire.keyframe, now: 100)
    _ = bench.picture(1040, now: 5000)
    _ = bench.picture(1080, now: 5210)
    func heard(_ timeMs: Int) -> [PictureEffect] {
      bench.line.bytes(TrialWire.messages(.init(kind: .audioFrame, seq: 91, timeMs: timeMs), Data([1]))[0], now: 5210)
    }
    XCTAssertEqual(heard(900), [], "before the picture it moved to, and over")
    XCTAssertEqual(heard(1080), [.sound(Data([1]), atMs: 5210 + PictureClock.targetMs)])
  }

  /// A call has the sound, or its renderer failed: the pictures do not wait for it, and every frame is still given,
  /// because the owner tries with them whether the sound is back.
  func testWhileTheSoundIsTakenThePicturesDoNotWaitForItAndItsFramesAreStillGiven() {
    func late(isTaken: Bool) -> (moves: Int, given: Int) {
      var bench = Bench(sound: true)
      bench.open()
      let soundConfig = Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08])
      _ = bench.line.bytes(TrialWire.messages(.init(kind: .audioConfig, seq: 90, timeMs: 0), soundConfig)[0], now: 50)
      bench.line.soundTaken(isTaken, now: 60)
      var given = 0
      for index in 0..<40 {
        _ = bench.picture(1000 + index * 40, flags: index == 0 ? TrialWire.keyframe : 0, now: 100 + index * 40)
        // Each frame 400 ms after the picture of its moment: over, when the pictures wait their own 120 ms.
        given += bench.line.bytes(TrialWire.messages(.init(kind: .audioFrame, seq: 91, timeMs: 600 + index * 40), Data([1]))[0], now: 100 + index * 40).count
      }
      return (bench.line.clockMoves, given)
    }
    XCTAssertGreaterThan(late(isTaken: false).moves, 0, "heard, the timeline moves for it")
    XCTAssertEqual(late(isTaken: true).moves, 0)
    XCTAssertEqual(late(isTaken: true).given, 40)
  }

  func testMutedAndUnmutedItStaysOnTheSameStreamAndKeyframe() {
    var bench = Bench(sound: true)
    bench.open()
    XCTAssertEqual(shownAt(bench.picture(1000, flags: TrialWire.keyframe, now: 100)).count, 1)
    XCTAssertEqual(bench.line.setSound(false, now: 110), [.send(.setAudio(stream: 1, isOn: false)), .flushSound])
    XCTAssertEqual(shownAt(bench.picture(1040, now: 140)).count, 1, "the next picture still follows the first keyframe")
    XCTAssertEqual(bench.line.setSound(true, now: 150), [.send(.setAudio(stream: 1, isOn: true))])
    XCTAssertEqual(shownAt(bench.picture(1080, now: 180)).count, 1)
  }

  /// Between the opening and the hub's answer no command can be sent: an unmute there was lost for good.
  func testAnUnmuteBeforeTheHubHasOpenedIsSaidWithTheAnswer() {
    var bench = Bench(sound: false)
    _ = bench.line.carrierOpened(now: 0)
    _ = bench.line.text(welcome, now: 10)
    XCTAssertEqual(bench.line.setSound(true, now: 12), [])
    XCTAssertEqual(sent(bench.line.text(opened(1), now: 20)), [.setAudio(stream: 1, isOn: true)])
  }

  func testAnUnmuteThatTheHubNeverAnswersIsSaidAfterASecond() {
    var bench = Bench(sound: false)
    bench.open()
    _ = bench.line.setSound(true, now: 100)
    let said = events(bench.line.tick(now: 1100))
    XCTAssertEqual(said, [.heard(SoundReport(word: .noFrames, afterMs: 1000, frames: 0, late: 0, lateByMs: 0))])
  }

  func testQualityIsAskedOfTheOpenStream() {
    var bench = Bench()
    XCTAssertEqual(bench.line.setQuality(.high), [], "kept for the open")
    bench.open()
    XCTAssertEqual(bench.line.setQuality(.high), [])
    XCTAssertEqual(bench.line.setQuality(.low), [.send(.setProfile(stream: 1, profile: .low))])
  }

  func testItEndsByItselfAndNothingFollowsAnEnd() {
    var late = Bench()
    _ = late.line.carrierOpened(now: 0)
    XCTAssertEqual(late.line.nextMs, 3000)
    XCTAssertEqual(late.line.tick(now: 3000), [.flushSound, .event(.state(.ended(.late))), .close(code: 1000)])

    var lost = Bench()
    lost.open()
    XCTAssertEqual(lost.line.carrierEnded(now: 10), [.flushSound, .event(.state(.ended(.connectionLost)))])
    XCTAssertEqual(lost.picture(0, flags: TrialWire.keyframe, now: 20), [])
    XCTAssertNil(lost.line.nextMs)

    var stopped = Bench()
    stopped.open()
    XCTAssertEqual(sent(stopped.line.stop(now: 10)), [.close(stream: 1), .bye(reason: "normal")])
    XCTAssertEqual(stopped.line.state, .ended(.stopped))

    var bye = Bench()
    bye.open()
    XCTAssertEqual(events(bye.line.text(#"{"t":"bye","reason":"access-changed"}"#, now: 10)), [.state(.ended(.hub("access-changed")))])
  }

  func testACameraThatWakesHasLonger() {
    var bench = Bench()
    bench.open()
    XCTAssertEqual(events(bench.line.text(#"{"t":"state","stream":1,"state":"waking"}"#, now: 100)), [.state(.waking)])
    XCTAssertEqual(bench.line.tick(now: 25_000), [])
    XCTAssertEqual(events(bench.line.tick(now: 30_100)), [.state(.ended(.late))])
  }
}
