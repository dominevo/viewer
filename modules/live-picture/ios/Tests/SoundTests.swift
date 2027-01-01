import AVFoundation
import LiveCallCore
import XCTest

@testable import LivePictureCore
@testable import LivePictureRender

/// A camera whose sound reaches the phone `lagMs` after the picture of its moment.
private struct Lagged {
  var clock = PictureClock()
  /// How long before its moment each frame of sound came.
  private(set) var leads: [Int] = []
  private(set) var waits: [Int] = []
  private(set) var speeds: [Double] = []
  private(set) var moves: [TimelineMove] = []
  private var seq = 0

  mutating func play(_ seconds: Int, from startMs: Int = 0, lagMs: (Int) -> Int, hasSound: Bool = true) {
    for timeMs in stride(from: startMs, to: startMs + seconds * 1000, by: 20) {
      let now = timeMs + 1000
      if (timeMs - startMs) % 40 == 0 {
        seq += 1
        let placed = clock.place(unit(seq, timeMs, key: seq == 1), now: now)
        if case .show(let atMs) = placed.placement { waits.append(atMs - now) }
        moves.append(placed.moved)
        speeds.append(clock.rate)
      }
      let lag = lagMs(timeMs)
      if hasSound, timeMs >= lag, let atMs = clock.soundAt(timeMs: timeMs - lag, now: now) { leads.append(atMs - now) }
    }
  }
}

final class SoundLeadTests: XCTestCase {
  func testLateSoundGetsTheLeadItsRendererNeedsAndThePictureWaitsWithIt() {
    for lag in [0, 80, 130, 250, 400] {
      var camera = Lagged()
      camera.clock.listens(true)
      camera.play(20, lagMs: { _ in lag })
      XCTAssertGreaterThanOrEqual(camera.leads.suffix(900).min() ?? -1, SoundLead.neededMs, "lag \(lag)")
      XCTAssertLessThanOrEqual(camera.clock.moves, 2, "lag \(lag)")
      XCTAssertEqual(Double(camera.waits.last ?? 0), Double((camera.leads.last ?? 0) + lag), accuracy: 1, "one offset for both, lag \(lag)")
    }
  }

  func testTheOlderSoundAHubBeginsWithMovesNothing() {
    var camera = Lagged()
    camera.clock.listens(true)
    _ = camera.clock.place(unit(1, 0, key: true), now: 1000)
    for timeMs in stride(from: -3500, to: 0, by: 32) { _ = camera.clock.soundAt(timeMs: timeMs, now: 1010) }
    XCTAssertEqual(camera.clock.moves, 0)
    camera.play(10, lagMs: { _ in 80 })
    XCTAssertLessThanOrEqual(camera.waits.last ?? 9999, 80 + SoundLead.neededMs + 100, "and the picture is not held back for it")
  }

  func testSoundLaterThanTheMostIsLeftOutRatherThanThePictureGrownOld() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(20, lagMs: { _ in 1300 })
    XCTAssertLessThanOrEqual(camera.waits.max() ?? 9999, SoundLead.waitMaxMs + 60)
  }

  func testOneLateBurstOfSoundMovesNothing() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(10, lagMs: { _ in 60 })
    let moves = camera.clock.moves
    camera.play(5, from: 10_000, lagMs: { $0 < 10_200 ? 300 : 60 })
    XCTAssertEqual(camera.clock.moves, moves)
  }

  /// A packet lost twice holds pictures and sound, then all of it comes at once.
  private func stand(_ standMs: Int, camera: inout Lagged, from startMs: Int) -> [Int] {
    let now = startMs + standMs + 1000
    return stride(from: startMs - 60, to: startMs + standMs - 60, by: 20).map { timeMs in
      (camera.clock.soundAt(timeMs: timeMs, now: now) ?? .min) - now
    }
  }

  func testSoundThatStoodFor850MsIsAllPlayedAndTheSecondStandIsNotHeard() {
    for standMs in [400, 850] {
      var camera = Lagged()
      camera.clock.listens(true)
      camera.play(10, lagMs: { _ in 60 })
      XCTAssertGreaterThanOrEqual(stand(standMs, camera: &camera, from: 10_000).min() ?? -1, SoundLead.neededMs, "stood \(standMs)")
      let moves = camera.clock.moves
      camera.play(5, from: 10_000 + standMs, lagMs: { _ in 60 })
      XCTAssertLessThanOrEqual(camera.waits.last ?? 9999, SoundLead.waitMaxMs)
      XCTAssertGreaterThanOrEqual(stand(standMs, camera: &camera, from: 15_000 + standMs).min() ?? -1, 100, "the second of \(standMs)")
      XCTAssertEqual(camera.clock.moves, moves, "the wait that was won covers it")
    }
  }

  func testAfterAStandTheWaitIsWornOffByTheSpeedAndNotByAJump() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(10, lagMs: { _ in 60 })
    _ = stand(850, camera: &camera, from: 10_000)
    let moves = camera.clock.moves
    camera.play(20, from: 10_850, lagMs: { _ in 60 })
    XCTAssertEqual(camera.clock.rate, 1 + PictureClock.trimMax)
    XCTAssertEqual(camera.clock.moves, moves)
  }

  /// One old picture at the end of a stand says little of how long the pictures wait, and each change of speed is a hole.
  func testALineThatStandsAgainAndAgainDoesNotSwitchTheSpeedToAndFro() {
    var clock = PictureClock()
    clock.listens(true)
    var speeds: [Double] = []
    for now in stride(from: 0, to: 30_000, by: 20) {
      let inRound = now % 4000
      if now >= 4000, inRound < 850 { continue }
      // At the end of a stand all that waited comes, in its order.
      let waitedMs = now >= 4000 && inRound < 870 ? 860 : 0
      for timeMs in stride(from: now - waitedMs, through: now, by: 20) {
        if timeMs % 40 == 0 { _ = clock.place(unit(timeMs / 40 + 1, timeMs, key: timeMs == 0), now: now + 1000) }
        if timeMs >= 80 { _ = clock.soundAt(timeMs: timeMs - 80, now: now + 1000) }
        speeds.append(clock.rate)
      }
    }
    XCTAssertLessThanOrEqual(zip(speeds, speeds.dropFirst()).filter { $0 != $1 }.count, 2)
  }

  func testAStandPastTheMostLeavesItsSoundOutAndGrowsNoDelay() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(10, lagMs: { _ in 60 })
    let moves = camera.clock.moves
    XCTAssertLessThan(stand(3000, camera: &camera, from: 10_000).min() ?? 0, 0)
    camera.play(5, from: 13_000, lagMs: { _ in 60 })
    XCTAssertEqual(camera.clock.moves, moves)
  }

  /// Every change of speed costs the sound about a tenth of a second.
  func testTheSpeedIsLeftAloneWhileTheWaitIsNearWhatItShouldBe() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(60, lagMs: { 90 + ($0 / 20 % 5) * 15 })
    XCTAssertEqual(Set(camera.speeds.dropFirst(25)).count, 1)
  }

  func testMutedAgainThePicturesGoBackToTheirOwnWaitWithoutAJump() {
    var camera = Lagged()
    camera.clock.listens(true)
    camera.play(20, lagMs: { _ in 200 })
    let moves = camera.clock.moves
    camera.clock.listens(false)
    XCTAssertEqual(camera.clock.waitMs, PictureClock.targetMs)
    camera.play(4, from: 20_000, lagMs: { _ in 0 }, hasSound: false)
    XCTAssertEqual(camera.clock.moves, moves)
    XCTAssertGreaterThan(camera.clock.rate, 1, "worn off by the speed, which nobody sees")
  }
}

final class SoundTallyTests: XCTestCase {
  func testTheFirstFrameThatIsPlayedIsSaidOnceWhenItIsHeard() {
    var tally = SoundTally(askedAtMs: 1000)
    tally.came(leadMs: 40, now: 1200)
    tally.came(leadMs: 180, now: 1300)
    XCTAssertEqual(tally.nextMs, 1480)
    XCTAssertNil(tally.tick(now: 1479))
    XCTAssertEqual(tally.tick(now: 1480), SoundReport(word: .heard, afterMs: 480, frames: 2, late: 1, lateByMs: 60))
    XCTAssertNil(tally.tick(now: 9000))
    XCTAssertNil(tally.nextMs)
  }

  func testAfterASecondWithoutSoundTheReasonIsSaidAndTheFirstSoundStillAfterIt() {
    var none = SoundTally(askedAtMs: 0)
    XCTAssertEqual(none.tick(now: 1000), SoundReport(word: .noFrames, afterMs: 1000, frames: 0, late: 0, lateByMs: 0))
    XCTAssertNil(none.tick(now: 2000), "once")
    none.came(leadMs: 200, now: 3000)
    XCTAssertEqual(none.tick(now: 3200)?.word, .heard)

    var late = SoundTally(askedAtMs: 0)
    late.came(leadMs: -50, now: 500)
    late.came(leadMs: 20, now: 600)
    XCTAssertEqual(late.tick(now: 1000), SoundReport(word: .late, afterMs: 1000, frames: 2, late: 2, lateByMs: 150))
  }

  func testWhatWasThrownAwayBeforeItsMomentWasNotHeard() {
    var tally = SoundTally(askedAtMs: 0)
    tally.came(leadMs: 200, now: 100)
    tally.flushed(now: 150)
    XCTAssertEqual(tally.nextMs, SoundTally.dueMs)
  }
}

final class SurfaceSoundTests: XCTestCase {
  private let config = SoundConfig.read(Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08]))

  private func playing() throws -> PictureSurface {
    let surface = PictureSurface()
    surface.soundConfig(try config.get())
    surface.sound(Data([1, 2, 3]), atMs: surface.nowMs + 300)
    XCTAssertNotNil(surface.sound)
    return surface
  }

  /// Taking a renderer off and putting one on stops the timeline, and the picture with it.
  func testReplacedSoundKeepsItsRenderer() throws {
    let surface = try playing()
    let before = surface.sound
    surface.replaceSound()
    XCTAssertTrue(surface.sound === before)
    surface.flushSound()
    XCTAssertNil(surface.sound)
  }

  /// What a phone call or an app that wants the sound alone does: the system sets the speed to 0 by itself.
  func testATimelineTheSystemStoppedGoesOnWithoutSoundAndTheSoundComesBackLater() throws {
    let surface = try playing()
    surface.synchronizer.rate = 0
    let t0 = DispatchTime.now() + .seconds(10)
    surface.mend(now: t0)
    XCTAssertNotNil(surface.sound, "it may only be starting")
    surface.mend(now: t0 + .milliseconds(PictureSurface.standsMaxMs))
    XCTAssertNil(surface.sound)
    XCTAssertEqual(surface.trouble, .timelineStopped)
    let before = surface.nowMs
    usleep(200_000)
    XCTAssertGreaterThan(surface.nowMs, before + 100, "the picture goes on")
    surface.sound(Data([1, 2, 3]), atMs: surface.nowMs + 300)
    XCTAssertNil(surface.sound, "not at once: in a call each new renderer would stop the picture again")
  }

  func testANewRendererGetsLongerToStart() throws {
    let surface = try playing()
    surface.synchronizer.rate = 0
    let t0 = DispatchTime.now()
    surface.mend(now: t0)
    surface.mend(now: t0 + .milliseconds(PictureSurface.standsMaxMs))
    XCTAssertNotNil(surface.sound)
    surface.mend(now: t0 + .milliseconds(PictureSurface.startsMaxMs))
    XCTAssertNil(surface.sound)
  }
}
