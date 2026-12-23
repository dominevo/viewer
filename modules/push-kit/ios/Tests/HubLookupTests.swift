import XCTest

@testable import PushKitCore

private final class Counter: @unchecked Sendable {
  private let lock = NSLock()
  private var count = 0
  private var flag = false
  var value: Int { lock.withLock { count } }
  var cancelled: Bool { lock.withLock { flag } }
  func add() { lock.withLock { count += 1 } }
  func markCancelled() { lock.withLock { flag = true } }
}

/// The rules a configuration's lookups share (planning#1443): a bound that holds whatever the transport does, and a
/// process memory of what was asked.
final class HubLookupTests: XCTestCase {
  private let t0 = Date(timeIntervalSince1970: 1_000_000)

  private func elapsed(_ work: () async -> Void) async -> TimeInterval {
    let started = Date()
    await work()
    return Date().timeIntervalSince(started)
  }

  // MARK: the bound

  func testAnAnswerWithinTheBoundIsReturned() async {
    let answer = await HubLookup.bounded(2) { 7 }
    XCTAssertEqual(answer, 7)
  }

  func testASlowCallIsAnsweredAtTheBoundAndCancelled() async {
    let seen = Counter()
    var answer: Int? = 0
    let took = await elapsed {
      answer = await HubLookup.bounded(0.05) {
        do { try await Task.sleep(nanoseconds: 5_000_000_000) } catch { seen.markCancelled() }
        return 7
      }
    }
    XCTAssertNil(answer)
    XCTAssertLessThan(took, 1, "answered at the bound, not when the call ends")
    try? await Task.sleep(nanoseconds: 100_000_000)
    XCTAssertTrue(seen.cancelled, "the call is told to stop")
  }

  func testTheBoundHoldsEvenWhenTheCallIgnoresCancellation() async {
    let finished = Counter()
    var answer: Int? = 0
    let took = await elapsed {
      answer = await HubLookup.bounded(0.05) {
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
          DispatchQueue.global().asyncAfter(deadline: .now() + 0.8) { done.resume() }
        }
        finished.add()
        return 7
      }
    }
    XCTAssertNil(answer)
    XCTAssertLessThan(took, 0.5, "the loser is not awaited")
    XCTAssertEqual(finished.value, 0)
  }

  // MARK: the process memory

  func testAHeldKeyExpires() {
    let gate = HubLookupGate()
    XCTAssertFalse(gate.holds("a", now: t0))
    gate.hold("a", until: t0.addingTimeInterval(60))
    XCTAssertTrue(gate.holds("a", now: t0.addingTimeInterval(59)))
    XCTAssertFalse(gate.holds("b", now: t0), "by key")
    XCTAssertFalse(gate.holds("a", now: t0.addingTimeInterval(60)))
  }

  func testALineIsDueOncePerWindowAndKey() {
    let gate = HubLookupGate()
    XCTAssertTrue(gate.due("line", now: t0, window: 300))
    XCTAssertFalse(gate.due("line", now: t0.addingTimeInterval(1), window: 300))
    XCTAssertFalse(gate.due("line", now: t0.addingTimeInterval(299), window: 300))
    XCTAssertTrue(gate.due("other", now: t0.addingTimeInterval(1), window: 300))
    XCTAssertTrue(gate.due("line", now: t0.addingTimeInterval(300), window: 300))
  }

  // MARK: hub calendars

  private let home = CalendarInfo(id: "home", name: "Home", colorHex: "#FF0000", source: .hub)
  private let work = CalendarInfo(id: "work", name: "Work", colorHex: "#00FF00", source: .hub)

  private func file(_ calendars: [CalendarInfo], answered: Bool = true) -> CalendarCacheFile {
    CalendarCacheFile(slot: "hub-a", calendars: calendars, calendarsUpdatedAt: answered ? t0 : nil)
  }

  private func lookup(
    _ ids: [String], file: CalendarCacheFile, gate: HubLookupGate, after seconds: TimeInterval = 0, reads: Counter,
    bound: TimeInterval = 2, hub: [CalendarInfo]?, delay: UInt64 = 0
  ) async -> CalendarPickLookup.Answer {
    await CalendarPickLookup.calendars(naming: ids, file: file, gate: gate, now: t0.addingTimeInterval(seconds), bound: bound) {
      reads.add()
      if delay > 0 { try? await Task.sleep(nanoseconds: delay) }
      return hub
    }
  }

  func testAListThatNamesEveryPickAnswersWithoutTheHub() async {
    let reads = Counter()
    let answer = await lookup(["home"], file: file([home, work]), gate: HubLookupGate(), after: 86_400, reads: reads, hub: [])
    XCTAssertEqual(answer, CalendarPickLookup.Answer(calendars: [home, work], complete: true))
    XCTAssertEqual(reads.value, 0)
  }

  func testACalendarTheHubNoLongerListsIsAskedOnceNotOnEveryRedraw() async {
    let gate = HubLookupGate()
    let reads = Counter()
    for seconds in [0.0, 5, HubLookup.missWindow - 1] {
      let answer = await lookup(["home", "gone"], file: file([home]), gate: gate, after: seconds, reads: reads, hub: [home])
      XCTAssertEqual(answer, CalendarPickLookup.Answer(calendars: [home], complete: true), "the hub answered: the pick is gone")
    }
    XCTAssertEqual(reads.value, 1)
    _ = await lookup(["home", "gone"], file: file([home]), gate: gate, after: HubLookup.missWindow + 1, reads: reads, hub: [home])
    XCTAssertEqual(reads.value, 2, "but not forever")
  }

  func testAListEmptiedAfterAMissDoesNotDropThePicks() async {
    let gate = HubLookupGate()
    let reads = Counter()
    _ = await lookup(["home", "gone"], file: file([home]), gate: gate, after: 0, reads: reads, hub: [home])
    let answer = await lookup(["home"], file: file([], answered: false), gate: gate, after: 5, reads: reads, hub: [home])
    XCTAssertEqual(answer, CalendarPickLookup.Answer(calendars: [], complete: false), "no list held: the pick keeps its id")
  }

  func testAFileTheHubNeverAnsweredIsReadOnceAndThenLeftAlone() async {
    let gate = HubLookupGate()
    let reads = Counter()
    for seconds in [0.0, 1, HubLookup.retryWindow - 1] {
      let answer = await lookup(["home"], file: file([], answered: false), gate: gate, after: seconds, reads: reads, hub: nil)
      XCTAssertEqual(answer, CalendarPickLookup.Answer(calendars: [], complete: false), "unanswered: the picks keep their ids")
    }
    XCTAssertEqual(reads.value, 1, "an unreachable hub is not waited for on every redraw")
    let later = await lookup(["home"], file: file([], answered: false), gate: gate, after: HubLookup.retryWindow + 1, reads: reads, hub: [home])
    XCTAssertEqual(later, CalendarPickLookup.Answer(calendars: [home], complete: true))
  }

  func testASlowHubIsNotWaitedForPastTheBound() async {
    let gate = HubLookupGate()
    let reads = Counter()
    var answer: CalendarPickLookup.Answer?
    let took = await elapsed {
      answer = await lookup(["gone"], file: file([home]), gate: gate, reads: reads, bound: 0.05, hub: [home], delay: 5_000_000_000)
    }
    XCTAssertEqual(answer, CalendarPickLookup.Answer(calendars: [home], complete: false))
    XCTAssertLessThan(took, 1)
    _ = await lookup(["gone"], file: file([home]), gate: gate, after: 1, reads: reads, bound: 0.05, hub: [home])
    XCTAssertEqual(reads.value, 1, "and it is left alone for the retry window")
  }
}
