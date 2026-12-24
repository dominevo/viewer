import XCTest

@testable import PushKitCore

final class ControlsReservationTests: XCTestCase {
  func testSystemPushWithGrantDoesNotReserve() {
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: 0, cachedEntryCount: nil), .skip(reason: "no-device"))
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: nil, cachedEntryCount: nil), .skip(reason: "no-device"))
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: -3, cachedEntryCount: 4), .skip(reason: "no-device"))
  }

  func testCachedZeroDoesNotReserve() {
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: 7, cachedEntryCount: 0), .skip(reason: "cached-empty"))
  }

  func testCachedControlsAndUnknownDeviceReserve() {
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: 7, cachedEntryCount: 3), .reserve)
    XCTAssertEqual(ControlsReservation.decide(hasGrant: true, deviceID: 7, cachedEntryCount: nil), .reserve)
  }

  func testNoGrantNeverReserves() {
    XCTAssertEqual(ControlsReservation.decide(hasGrant: false, deviceID: 7, cachedEntryCount: 3), .skip(reason: "no-grant"))
  }

  func testEntryCountDistinguishesEmptyFromUnknown() throws {
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cr-\(UUID().uuidString)")
    addTeardownBlock { try? FileManager.default.removeItem(at: dir) }
    let cache = ControlsPreviewCache(directory: dir)
    XCTAssertNil(cache.entryCount(deviceID: 9, version: "AbCd-_1234x"))
    cache.write(CameraControls.Preview(deviceID: 9, entries: [], listedAt: Date(), version: "AbCd-_1234x"), readAt: Date())
    XCTAssertEqual(cache.entryCount(deviceID: 9, version: "AbCd-_1234x"), 0)
  }
}
