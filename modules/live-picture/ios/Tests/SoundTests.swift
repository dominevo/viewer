import AVFoundation
import LiveCallCore
import XCTest

@testable import LivePictureCore
@testable import LivePictureRender

/// A camera, a hub and a view, a ms at a time. The camera makes a picture every 40 ms and a frame of sound every 32;
/// the hub sends the frame of a moment `lagMs` after its picture; everything comes over one way, in its order, each up
/// to `jitterMs` late, and nothing while the way stands. The timeline of the view runs at the speed the clock asked
/// for last, skips when the clock says so, and stands while the device says so.
private struct World {
  var clock = PictureClock()
  var lagMs = 80
  var jitterMs = 0
  /// Device ms in which nothing comes; what was held comes at their end, in its order.
  var stands: [Range<Int>] = []
  /// Device ms in which the timeline does not go on, as while a sound renderer starts.
  var stops: [Range<Int>] = []
  private(set) var device = 0
  private var timeline = 1000.0
  private var rate = 1.0
  private var seed: UInt64 = 7
  private var waiting: [(at: Int, isSound: Bool, timeMs: Int)] = []
  private var cameAt = 0
  private var soundCameAt = 0

  /// Of each frame of sound that came, how long before its moment; `Int.min` where no picture has set the timeline.
  private(set) var leads: [Int] = []
  /// Of each picture that came, how far ahead it was placed, and where.
  private(set) var waits: [Int] = []
  private(set) var shownAt: [Int] = []
  private(set) var speeds: [Double] = []
  private(set) var skips: [Int] = []
  var speedChanges: Int { zip(speeds, speeds.dropFirst()).filter { $0 != $1 }.count }
  var now: Int { Int(timeline.rounded()) }

  private mutating func late() -> Int {
    seed = seed &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
    return jitterMs == 0 ? 0 : Int(seed >> 33) % (jitterMs + 1)
  }

  /// The hub gives the sound it has kept: `ms` of it, over `overMs`, and what is made meanwhile behind it.
  mutating func kept(_ ms: Int, overMs: Int = 0) {
    let newest = (device - lagMs) / 32 * 32
    let frames = Array(stride(from: newest - ms, through: newest, by: 32))
    for (index, timeMs) in frames.enumerated() { waiting.append((device + overMs * (index + 1) / frames.count, true, timeMs)) }
    soundCameAt = device + overMs
  }

  mutating func play(ms: Int, hasSound: Bool = true) {
    for _ in 0..<ms {
      if device % 40 == 0 { send(isSound: false, timeMs: device) }
      if hasSound, device >= lagMs, (device - lagMs) % 32 == 0 { send(isSound: true, timeMs: device - lagMs) }
      for message in waiting.filter({ $0.at <= device }) { came(message.isSound, message.timeMs) }
      waiting.removeAll { $0.at <= device }
      device += 1
      if !stops.contains(where: { $0.contains(device) }) { timeline += rate }
    }
  }

  private mutating func send(isSound: Bool, timeMs: Int) {
    var at = max(cameAt, isSound ? soundCameAt : 0, device + late())
    if let stand = stands.first(where: { $0.contains(at) }) { at = stand.upperBound }
    cameAt = isSound && at == soundCameAt ? cameAt : at
    waiting.append((at, isSound, timeMs))
  }

  private mutating func came(_ isSound: Bool, _ timeMs: Int) {
    guard !isSound else { return leads.append(clock.soundAt(timeMs: timeMs, now: now).map { $0 - now } ?? .min) }
    let placed = clock.place(unit(timeMs / 40 + 1, timeMs, key: timeMs == 0), now: now)
    if placed.skipMs > 0 {
      skips.append(placed.skipMs)
      timeline += Double(placed.skipMs)
    }
    if case .show(let atMs) = placed.placement {
      waits.append(atMs - now)
      shownAt.append(atMs)
    }
    rate = clock.rate
    speeds.append(rate)
  }
}

final class SoundLeadTests: XCTestCase {
  private func listening(lag: Int = 80, jitter: Int = 0) -> World {
    var world = World()
    world.lagMs = lag
    world.jitterMs = jitter
    world.clock.listens(true)
    return world
  }

  func testLateSoundGetsTheLeadItsRendererNeedsAndThePictureWaitsNoLongerThanThat() {
    for (lag, jitter) in [(0, 0), (80, 0), (130, 40), (250, 0), (400, 60)] {
      var world = listening(lag: lag, jitter: jitter)
      world.play(ms: 20_000)
      XCTAssertGreaterThanOrEqual(world.leads.suffix(300).min() ?? -1, SoundTally.playedLeadMs, "lag \(lag)")
      XCTAssertLessThanOrEqual(world.clock.waitedMs, lag + jitter + SoundLead.neededMs + SoundLead.marginMs + 40, "lag \(lag)")
      XCTAssertEqual(world.speedChanges, 0, "lag \(lag)")
    }
  }

  func testTheSoundAHubHadKeptIsNeverTakenForLateSound() {
    for overMs in [0, 600] {
      var world = listening()
      world.play(ms: 2000, hasSound: false)
      world.kept(3500, overMs: overMs)
      world.play(ms: 10_000)
      XCTAssertLessThanOrEqual(world.clock.waitedMs, 80 + SoundLead.neededMs + SoundLead.marginMs + 40, "at the start, over \(overMs)")
      world.clock.listens(false)
      world.play(ms: 3000, hasSound: false)
      world.clock.listens(true)
      world.kept(3500, overMs: overMs)
      world.play(ms: 10_000)
      XCTAssertLessThanOrEqual(world.clock.waitedMs, 80 + SoundLead.neededMs + SoundLead.marginMs + 40, "after an unmute, over \(overMs)")
      XCTAssertGreaterThanOrEqual(world.leads.suffix(100).min() ?? -1, SoundTally.playedLeadMs)
    }
  }

  func testSoundLaterThanTheMostIsLeftOutRatherThanThePictureGrownOld() {
    var world = listening(lag: 1300)
    world.play(ms: 20_000)
    XCTAssertEqual(world.clock.moves, 0)
    XCTAssertEqual(world.clock.waitMs, PictureClock.targetMs)
    var near = listening(lag: SoundLead.waitMaxMs - SoundLead.neededMs - SoundLead.marginMs - 20)
    near.play(ms: 20_000)
    XCTAssertGreaterThanOrEqual(near.leads.last ?? -1, SoundLead.neededMs, "and up to the most it is waited for")
    XCTAssertLessThanOrEqual(near.clock.waitMs, SoundLead.waitMaxMs)
  }

  func testSoundThatStoodIsAllPlayedAndTheNextStandIsNotHeard() {
    for standMs in [400, 850] {
      var world = listening()
      world.stands = [10_000..<10_000 + standMs, 14_000..<14_000 + standMs]
      world.play(ms: 10_000)
      let before = world.leads.count
      world.play(ms: 4000)
      XCTAssertGreaterThanOrEqual(world.leads.dropFirst(before).min() ?? -1, SoundLead.neededMs, "nothing of what stood \(standMs) ms is lost")
      let moves = world.clock.moves
      world.play(ms: 4000)
      XCTAssertEqual(world.clock.moves, moves, "the wait that was won covers the second")
      XCTAssertGreaterThanOrEqual(world.leads.suffix(100).min() ?? -1, SoundTally.playedLeadMs)
    }
  }

  func testOfAStandPastTheMostOnlyWhatTheMostAllowsIsPlayed() {
    var world = listening()
    world.stands = [10_000..<13_000]
    world.play(ms: 18_000)
    XCTAssertLessThan(world.leads.min() ?? 0, 0, "the oldest of it is left out")
    XCTAssertLessThanOrEqual(world.waits.max() ?? 9999, PictureClock.aheadMaxWithSoundMs)
  }

  /// The bound the document states, with all that makes a view late at once.
  func testNoPictureIsEverPlacedFurtherAheadThanTheBound() {
    var world = listening(lag: 900, jitter: 60)
    world.stops = [3000..<5000, 20_000..<21_500]
    world.stands = [9000..<9850, 13_000..<13_850, 30_000..<30_850]
    world.play(ms: 40_000)
    XCTAssertLessThanOrEqual(world.waits.max() ?? 9999, PictureClock.aheadMaxWithSoundMs)
    XCTAssertFalse(world.skips.isEmpty, "a timeline that stood for 2 s is past it")
    XCTAssertEqual(world.shownAt, world.shownAt.sorted(), "and no picture is placed before one that came before it")
  }

  func testAWaitThatIsNoLongerNeededIsWornOffWithin35SecondsWithTwoChangesOfSpeed() {
    var world = listening()
    world.stands = [10_000..<10_850, 14_000..<14_850]
    world.play(ms: 15_000)
    XCTAssertGreaterThan(world.clock.waitedMs, 900)
    world.play(ms: 35_000)
    XCTAssertLessThan(world.clock.waitedMs, 80 + SoundLead.neededMs + SoundLead.marginMs + Int(PictureClock.soundBandMs), "speeds \(Set(world.speeds).sorted())")
    XCTAssertEqual(world.speedChanges, 2, "each is a hole of a tenth of a second")
    XCTAssertLessThanOrEqual(world.speeds.max() ?? 9, 1 + PictureClock.wearMax + PictureClock.trimMax)
    XCTAssertGreaterThanOrEqual(world.leads.suffix(1000).min() ?? -1, SoundTally.playedLeadMs, "and nothing of the sound is lost for it")
    XCTAssertTrue(world.skips.isEmpty)
  }

  func testATimelineThatStoodWhileARendererStartedIsWornOffAsWell() {
    var world = listening()
    world.play(ms: 3000, hasSound: false)
    world.stops = [3000..<3600]
    world.play(ms: 30_000)
    XCTAssertLessThan(world.clock.waitedMs, 80 + SoundLead.neededMs + SoundLead.marginMs + Int(PictureClock.soundBandMs))
    XCTAssertEqual(world.speedChanges, 2)
  }

  func testMutedWithALongWaitTheTimelineSkipsAndNoPictureIsShownOutOfItsOrder() {
    var world = listening(lag: 400)
    world.play(ms: 15_000)
    XCTAssertGreaterThan(world.clock.waitedMs, PictureClock.aheadMaxMs)
    world.clock.listens(false)
    world.play(ms: 2000, hasSound: false)
    XCTAssertEqual(world.skips.count, 1)
    XCTAssertEqual(Double(world.waits.last ?? 0), Double(PictureClock.targetMs), accuracy: 15, "as prompt as a view that was never heard")
    XCTAssertEqual(world.shownAt, world.shownAt.sorted())
    XCTAssertEqual(Set(world.shownAt).count, world.shownAt.count, "and none twice")
  }

  func testMutedWithAShortWaitThePicturesGoBackByTheSpeedWhichNobodySees() {
    var world = listening(lag: 100)
    world.play(ms: 15_000)
    world.clock.listens(false)
    XCTAssertEqual(world.clock.waitMs, PictureClock.targetMs)
    world.play(ms: 4000, hasSound: false)
    XCTAssertTrue(world.skips.isEmpty)
    XCTAssertGreaterThan(world.clock.rate, 1)
  }
}

final class SoundCareTests: XCTestCase {
  private func playing(at now: Int = 0) -> SoundCare {
    var care = SoundCare()
    XCTAssertEqual(care.makes(now: now), .timeline)
    care.made(.timeline, now: now)
    return care
  }

  func testTheFirstRendererOfAnUnmuteIsGivenTimeToStartAndALaterStandIsNot() {
    var care = playing()
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 0), .none)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: SoundCare.startsMaxMs - 1), .none)
    XCTAssertEqual(care.look(failed: nil, stands: false, now: 5000), .none)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 6000), .none)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 6000 + SoundCare.standsMaxMs), .drop)
    XCTAssertEqual(care.trouble, .timelineStopped)
  }

  func testAfterTroubleARendererIsTriedAsideAndOnlyOneThatRunsComesBackToTheTimeline() {
    var care = playing()
    XCTAssertEqual(care.look(failed: -11_800, stands: false, now: 100), .drop)
    XCTAssertEqual(care.trouble, .rendererFailed(-11_800))
    XCTAssertNil(care.makes(now: 100 + SoundCare.againMinMs - 1))
    XCTAssertEqual(care.makes(now: 1100), .aside, "where it can stop nothing")
    care.made(.aside, now: 1100)
    XCTAssertNotNil(care.trouble)
    XCTAssertEqual(care.look(failed: nil, stands: false, now: 1100), .none)
    XCTAssertEqual(care.look(failed: nil, stands: false, now: 1100 + SoundCare.provenMs), .join)
    XCTAssertEqual(care.makes(now: 1400), .timeline)
    care.made(.timeline, now: 1400)
    XCTAssertNil(care.trouble)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 1500), .none)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 1500 + SoundCare.standsMaxMs), .drop, "it was seen to run: it gets no long start")
  }

  func testEachFurtherTroubleDoublesThePauseUpToTheMostAndARendererThatIsWellEndsThat() {
    var care = playing()
    var now = 0
    XCTAssertEqual(care.look(failed: 1, stands: false, now: now), .drop)
    for pauseMs in [1000, 2000, 4000, 8000, 8000] {
      XCTAssertNil(care.makes(now: now + pauseMs - 1), "\(pauseMs)")
      now += pauseMs
      XCTAssertEqual(care.makes(now: now), .aside, "\(pauseMs)")
      care.made(.aside, now: now)
      XCTAssertEqual(care.look(failed: nil, stands: true, now: now), .none)
      now += SoundCare.startsMaxMs
      XCTAssertEqual(care.look(failed: nil, stands: true, now: now), .drop)
    }
    now += 8000
    care.made(.aside, now: now)
    _ = care.look(failed: nil, stands: false, now: now)
    XCTAssertEqual(care.look(failed: nil, stands: false, now: now + SoundCare.provenMs), .join)
    care.made(.timeline, now: now + 300)
    XCTAssertEqual(care.look(failed: nil, stands: false, now: now + 300 + SoundCare.wellMs), .none)
    XCTAssertEqual(care.look(failed: 2, stands: false, now: now + 4000), .drop)
    XCTAssertEqual(care.makes(now: now + 4000 + SoundCare.againMinMs), .aside, "a first trouble again")
  }

  func testACallTakesTheSoundOffAtOnceAndItsEndTriesAtOnce() {
    var care = playing()
    _ = care.look(failed: nil, stands: false, now: 5000)
    XCTAssertEqual(care.held(true, now: 6000), .drop, "before the timeline stands for it")
    XCTAssertEqual(care.trouble, .timelineStopped)
    care.made(.aside, now: 7000)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 7000), .none)
    XCTAssertEqual(care.look(failed: nil, stands: true, now: 7000 + SoundCare.startsMaxMs), .drop)
    XCTAssertNil(care.makes(now: 9500))
    XCTAssertEqual(care.held(false, now: 9500), .none)
    XCTAssertEqual(care.makes(now: 9500), .aside)
  }

  func testAnUnmuteInACallIsTriedAsideAndMutedNothingIsMade() {
    var care = SoundCare()
    XCTAssertEqual(care.held(true, now: 0), .none)
    XCTAssertNil(care.trouble, "nobody listens")
    XCTAssertEqual(care.makes(now: 10), .aside)
    care.clear()
    XCTAssertEqual(care.makes(now: 20), .aside, "what the system said stays true over a mute")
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
    surface.sound(Data([1, 2, 3]), atMs: surface.nowMs + 300, now: 0)
    XCTAssertNotNil(surface.sound)
    return surface
  }

  func testASkipPutsTheTimelineForwardAndKeepsTheRenderer() throws {
    let muted = PictureSurface()
    let now = muted.nowMs
    muted.skip(ms: 700)
    XCTAssertGreaterThanOrEqual(muted.nowMs, now + 700)
    let surface = try playing()
    let before = surface.sound
    surface.skip(ms: 700)
    XCTAssertTrue(surface.sound === before)
    surface.flushSound()
    XCTAssertNil(surface.sound)
  }

  /// What a phone call or an app that wants the sound alone does: the system sets the speed to 0 by itself.
  func testATimelineTheSystemStoppedGoesOnWithoutSoundWhichIsThenTriedAside() throws {
    let surface = try playing()
    surface.synchronizer.rate = 0
    surface.mend(now: 5000)
    XCTAssertNotNil(surface.sound)
    surface.mend(now: 5000 + SoundCare.standsMaxMs)
    XCTAssertNil(surface.sound)
    XCTAssertEqual(surface.trouble, .timelineStopped)
    let before = surface.nowMs
    usleep(200_000)
    XCTAssertGreaterThan(surface.nowMs, before + 100, "the picture goes on")
    surface.sound(Data([1, 2, 3]), atMs: surface.nowMs + 300, now: 5800)
    XCTAssertNil(surface.sound, "not at once")
    surface.sound(Data([1, 2, 3]), atMs: surface.nowMs + 300, now: 7000)
    XCTAssertNotNil(surface.sound)
    XCTAssertEqual(surface.synchronizer.renderers.count, 1, "on a timeline of its own: the pictures' has the layer alone")
    surface.aside?.rate = 0
    surface.mend(now: 7000)
    surface.mend(now: 7000 + SoundCare.startsMaxMs)
    XCTAssertNil(surface.sound)
    XCTAssertGreaterThan(surface.synchronizer.rate, 0, "and a try that comes to nothing stops no picture")
  }

  func testTheSystemsWordOfACallTakesTheSoundOffBeforeTheTimelineStands() throws {
    let surface = try playing()
    surface.held(true, now: 100)
    XCTAssertNil(surface.sound)
    XCTAssertEqual(surface.trouble, .timelineStopped)
    XCTAssertGreaterThan(surface.synchronizer.rate, 0)
  }
}
