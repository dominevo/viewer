import LiveCallCore
import LivePictureCore
import LivePictureTrial
import XCTest

/// A generated camera whose clock runs steadily fast or slow, 20 pictures a second by its own count, and the timeline
/// of a view that runs at the speed the clock asks for.
private struct DriftingCamera {
  struct Seen {
    var moves = 0
    var hidden = 0
    var rates: [Double] = []
    var leads: [Int] = []
    var rateChanges = 0
  }

  /// `drift` 0.004: the camera counts 1004 ms in a second. `jitterMs`: each picture is up to that late on its way.
  static func watch(drift: Double, seconds: Int, jitterMs: Int = 0) -> Seen {
    var clock = PictureClock()
    var seen = Seen()
    var random = SystemRandomNumberGenerator()
    var timeline = 1000.0
    var host = 0.0
    var rate = 1.0
    for index in 0..<(seconds * 20) {
      let cameraMs = index * 50
      let arrives = Double(cameraMs) / (1 + drift) + Double(jitterMs > 0 ? Int.random(in: 0...jitterMs, using: &random) : 0)
      timeline += max(0, arrives - host) * rate
      host = max(host, arrives)
      let now = Int(timeline.rounded())
      let placed = clock.place(PictureUnit(seq: index, timeMs: cameraMs, run: 1, epoch: 1, isKeyframe: index % 40 == 0, isAfterJump: false, isBurst: false, payload: Data()), now: now)
      if case .show(let atMs) = placed.placement { seen.leads.append(atMs - now - placed.skipMs) } else { seen.hidden += 1 }
      timeline += Double(placed.skipMs)
      if clock.rate != rate { seen.rateChanges += 1 }
      rate = clock.rate
      seen.rates.append(rate)
    }
    seen.moves = clock.moves
    return seen
  }
}

final class DriftTests: XCTestCase {
  func testACameraWhoseClockDriftsSteadilyIsFollowedByTheSpeedOfTheTimelineAndNeverByAStep() {
    for drift in [0.001, -0.001, 0.004, -0.004, 0.0003] {
      let seen = DriftingCamera.watch(drift: drift, seconds: 300)
      XCTAssertEqual(seen.moves, 0, "drift \(drift)")
      XCTAssertEqual(seen.hidden, 0, "no picture came too late to be shown, drift \(drift)")
      // What waits stays near the target the whole time, and is back at it in the end.
      XCTAssertGreaterThan(seen.leads.min() ?? 0, 60, "drift \(drift)")
      XCTAssertLessThan(seen.leads.max() ?? .max, 200, "drift \(drift)")
      let last = seen.leads.suffix(200)
      XCTAssertEqual(Double(last.reduce(0, +)) / Double(last.count), Double(PictureClock.targetMs), accuracy: 12, "drift \(drift)")
      // The timeline has taken the camera's speed.
      let speed = seen.rates.suffix(400).reduce(0, +) / 400
      XCTAssertEqual(speed, 1 + drift, accuracy: 0.0004, "drift \(drift)")
    }
  }

  func testTheSpeedStaysWithinWhatNobodyHearsAndChangesSeldom() {
    for drift in [0.004, -0.004, 0.03, -0.03] {
      let seen = DriftingCamera.watch(drift: drift, seconds: 120, jitterMs: 40)
      XCTAssertLessThanOrEqual(seen.rates.max() ?? 9, 1 + PictureClock.trimMax, "drift \(drift)")
      XCTAssertGreaterThanOrEqual(seen.rates.min() ?? 0, 1 - PictureClock.trimMax, "drift \(drift)")
      XCTAssertLessThanOrEqual(seen.rateChanges, 120 / 2 + 1, "at most one change in two seconds, drift \(drift)")
    }
  }

  func testADriftPastTheBoundIsStillSteppedButSeldomer() {
    // 3 % fast: 30 ms more wait each second. With no trim that is a step every 9 s; the trim takes 5 of the 30.
    let fast = DriftingCamera.watch(drift: 0.03, seconds: 120)
    XCTAssertGreaterThan(fast.moves, 0, "past the bound only a step helps")
    XCTAssertLessThanOrEqual(fast.moves, 11)
    XCTAssertEqual(fast.rates.last ?? 0, 1 + PictureClock.trimMax, accuracy: 0.0001)
  }

  func testAnUnevenWayWithASteadyClockLeavesTheSpeedAlmostAlone() {
    let seen = DriftingCamera.watch(drift: 0, seconds: 120, jitterMs: 45)
    XCTAssertEqual(seen.moves, 0)
    XCTAssertLessThanOrEqual(abs((seen.rates.last ?? 9) - 1), 0.0015)
    XCTAssertLessThan(Double(seen.hidden) / Double(120 * 20), 0.02)
  }

  func testANewViewStartsAtTheSpeedOfItsOwnClock() {
    var clock = PictureClock()
    XCTAssertEqual(clock.rate, 1)
    clock.clear()
    XCTAssertEqual(clock.rate, 1)
  }
}

final class DriftLineTests: XCTestCase {
  /// A camera whose clock is 0.4 % fast: it counts 50 ms while 49.8 pass here.
  private func speeds(sound: Bool, seconds: Int) -> (rates: [Double], flushes: Int, moves: Int) {
    var bench = Bench(sound: sound)
    bench.open()
    let soundConfig = Data([1, 1, 9, 2, 0, 0, 0x3e, 0x80]) + Data("mp4a.40.2".utf8) + Data([0x14, 0x08])
    _ = bench.line.bytes(TrialWire.messages(.init(kind: .audioConfig, seq: 90, timeMs: 0), soundConfig)[0], now: 0)
    var rates: [Double] = []
    var flushes = 0
    var timeline = 0.0
    var rate = 1.0
    for index in 0..<(seconds * 20) {
      timeline += 50 / 1.004 * rate
      let effects = bench.picture(index * 50, flags: index % 40 == 0 ? TrialWire.keyframe : 0, now: Int(timeline.rounded()))
      // The frame of sound of the moment 100 ms before: without one nobody knows how long the pictures must wait.
      if sound, index > 1 { _ = bench.line.bytes(TrialWire.messages(.init(kind: .audioFrame, seq: 91, timeMs: index * 50 - 100), Data([1]))[0], now: Int(timeline.rounded())) }
      for effect in effects {
        if case .rate(let next) = effect {
          rates.append(next)
          rate = next
        }
        if effect == .flushSound { flushes += 1 }
        if case .skip(let ms) = effect {
          flushes += 1
          timeline += Double(ms)
        }
      }
    }
    return (rates, flushes, bench.line.clockMoves)
  }

  func testTheLineTellsTheSpeedOfTheTimelineInSteps() {
    let seen = speeds(sound: false, seconds: 90)
    XCTAssertEqual(seen.moves, 0)
    XCTAssertEqual(seen.rates.last ?? 0, 1.004, accuracy: 0.0005)
    XCTAssertEqual(seen.rates, seen.rates.filter { abs($0 - 1) <= PictureClock.trimMax + 1e-9 })
    XCTAssertGreaterThan(seen.rates.count, 2, "it got there in steps")
  }

  /// Each change of speed is a hole in the sound: the drift is learned with one change, and followed after a second.
  func testWithSoundTheSameDriftIsFollowedWithTwoChangesOfSpeedAndNoFlush() {
    let seen = speeds(sound: true, seconds: 900)
    XCTAssertLessThanOrEqual(seen.moves, 1, "once, later, for the lag of the sound")
    XCTAssertEqual(seen.flushes, 0)
    XCTAssertEqual(seen.rates.count, 2)
    XCTAssertEqual(seen.rates.last ?? 0, 1.004, accuracy: 0.0005)
  }
}
