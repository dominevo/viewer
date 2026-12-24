import XCTest

@testable import PushKitCore

/// The one bounded wait of the delivery for the reads that run beside the still (planning#1502).
final class DeliveryGraceTests: XCTestCase {
  private let full = ControlsPreview.Budget.joinGrace

  /// How long a join took.
  private func joined(_ grace: DeliveryGrace, extensionElapsed: TimeInterval = 2) async -> TimeInterval {
    let before = Date()
    await grace.join(extensionElapsed: extensionElapsed)
    return Date().timeIntervalSince(before)
  }

  func testTwoSlowReadsCostOneGraceAndAreBothToldBeforeTheDelivery() async {
    var clock = Date(timeIntervalSince1970: 1_000)
    let grace = DeliveryGrace(now: { clock })
    var told: [String: TimeInterval] = [:]
    _ = grace.begin { told["content"] = $0 }
    clock = clock.addingTimeInterval(3.5)
    _ = grace.begin { told["controls"] = $0 }
    let took = await joined(grace)
    XCTAssertEqual(full, 1)
    XCTAssertEqual(told, ["content": full, "controls": full])
    XCTAssertGreaterThan(took, full * 0.9)
    XCTAssertLessThan(took, full * 1.8, "two graces in a row would be 2 s")
  }

  func testTheWaitEndsWithTheLastReadAndNotWithTheFirst() async {
    let grace = DeliveryGrace()
    var expired = false
    let first = grace.begin { _ in expired = true }
    let second = grace.begin { _ in expired = true }
    DispatchQueue.global().asyncAfter(deadline: .now() + 0.05) { first() }
    DispatchQueue.global().asyncAfter(deadline: .now() + 0.2) { second() }
    let took = await joined(grace)
    XCTAssertGreaterThan(took, 0.15)
    XCTAssertLessThan(took, full * 0.8)
    XCTAssertFalse(expired)
  }

  func testNoReadOrOneAlreadyEndedIsNoWait() async {
    let grace = DeliveryGrace()
    let empty = await joined(grace)
    XCTAssertLessThan(empty, 0.3)
    grace.begin { _ in XCTFail("it ended") }()
    let ended = await joined(grace)
    XCTAssertLessThan(ended, 0.3)
  }

  func testAnExtensionShortOfTimeOrAReadPastItsOwnBoundIsNoWait() async {
    var clock = Date(timeIntervalSince1970: 1_000)
    let grace = DeliveryGrace(now: { clock })
    var told: [TimeInterval] = []
    _ = grace.begin { told.append($0) }
    let short = await joined(grace, extensionElapsed: 22)
    XCTAssertLessThan(short, 0.3)
    _ = grace.begin { told.append($0) }
    clock = clock.addingTimeInterval(ControlsPreview.timeout)
    let past = await joined(grace)
    XCTAssertLessThan(past, 0.3)
    XCTAssertEqual(told, [0, 0])
  }
}
