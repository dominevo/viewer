import XCTest
@testable import SignificantLocationCore

private func fix(_ lat: Double, _ lon: Double = 9, accuracy: Double = 10) -> LocationFix {
  LocationFix(latitude: lat, longitude: lon, accuracy: accuracy, timestamp: 0)
}

final class MovingModeTests: XCTestCase {
  func testRegionRadiusIsWithinTheDesignedBand() {
    XCTAssertGreaterThanOrEqual(MovingPolicy.regionRadiusMeters, 150)
    XCTAssertLessThanOrEqual(MovingPolicy.regionRadiusMeters, 200)
  }

  func testWakersThatMeanMovementStartMovingMode() {
    XCTAssertTrue(MovingPolicy.startsMovingMode(.significantChange))
    XCTAssertTrue(MovingPolicy.startsMovingMode(.regionExit))
    XCTAssertTrue(MovingPolicy.startsMovingMode(.visitDeparture))
  }

  func testArrivalLaunchAndPlainFixDoNotStartTheGps() {
    XCTAssertFalse(MovingPolicy.startsMovingMode(.visitArrival))
    XCTAssertFalse(MovingPolicy.startsMovingMode(.launch))
    XCTAssertFalse(MovingPolicy.startsMovingMode(.fix))
  }

  func testRegionIsArmedOnlyAroundAGoodFix() {
    XCTAssertTrue(MovingPolicy.shouldArmRegion(accuracy: 30))
    XCTAssertTrue(MovingPolicy.shouldArmRegion(accuracy: MovingPolicy.maxRegionAccuracyMeters))
    XCTAssertFalse(MovingPolicy.shouldArmRegion(accuracy: MovingPolicy.maxRegionAccuracyMeters + 1))
    XCTAssertFalse(MovingPolicy.shouldArmRegion(accuracy: -1))
  }

  func testACachedPositionDoesNotArmARegion() {
    XCTAssertTrue(MovingPolicy.canArmRegion(accuracy: 30, ageSeconds: 10))
    XCTAssertTrue(MovingPolicy.canArmRegion(accuracy: 30, ageSeconds: MovingPolicy.maxRegionFixAgeSeconds))
    XCTAssertFalse(MovingPolicy.canArmRegion(accuracy: 30, ageSeconds: MovingPolicy.maxRegionFixAgeSeconds + 1))
    XCTAssertFalse(MovingPolicy.canArmRegion(accuracy: 30, ageSeconds: -5))
    XCTAssertFalse(MovingPolicy.canArmRegion(accuracy: 900, ageSeconds: 10))
  }

  func testStopsAtOnceWhenTheOsSaysStationary() {
    XCTAssertEqual(MovingPolicy.stopReason(now: 10, lastMovementAt: 9, osSaysStationary: true), .stationary)
  }

  func testStopsOnlyAtTheIdleTimeout() {
    let t = MovingPolicy.idleTimeoutSeconds
    XCTAssertNil(MovingPolicy.stopReason(now: 1000 + t - 1, lastMovementAt: 1000, osSaysStationary: false))
    XCTAssertEqual(MovingPolicy.stopReason(now: 1000 + t, lastMovementAt: 1000, osSaysStationary: false), .idle)
  }

  func testJitterIsNotMovement() {
    // about 11 m north, well under the threshold
    XCTAssertFalse(MovingPolicy.isMovement(from: fix(45.0), to: fix(45.0001)))
  }

  func testRealDisplacementIsMovement() {
    // about 111 m north
    XCTAssertTrue(MovingPolicy.isMovement(from: fix(45.0), to: fix(45.001)))
  }

  func testTheFirstFixIsMovement() {
    XCTAssertTrue(MovingPolicy.isMovement(from: nil, to: fix(45)))
  }

  func testCoarseFixesNeedMoreThanTheirNoiseToCountAsMovement() {
    // 111 m apart but 500 m accurate each: inside the noise, not movement
    XCTAssertFalse(MovingPolicy.isMovement(from: fix(45.0, accuracy: 500), to: fix(45.001, accuracy: 500)))
  }

  func testLogLineNamesReasonAndModeAndNoCoordinates() {
    let line = MovingPolicy.logLine(event: "wake", reason: "region-exit", moving: true)
    XCTAssertEqual(line, "[SignificantLocation] wake reason=region-exit mode=moving")
  }
}
