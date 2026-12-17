import Foundation

/// Pure decisions of the adaptive tracking (planning#1317): which sources wake a terminated app, when the
/// continuous "moving mode" starts, and when it gives up. No CoreLocation here, so `swift test` covers it.

/// What woke the native code. Each one is cheap and survives app termination.
public enum WakeReason: String, Equatable {
  case significantChange = "significant-change"
  case regionExit = "region-exit"
  case visitArrival = "visit-arrival"
  case visitDeparture = "visit-departure"
  case launch = "launch"
  case fix = "fix"
}

public enum StopReason: String, Equatable {
  case stationary = "stationary"
  case idle = "idle-timeout"
  case disabled = "disabled"
}

public enum MovingPolicy {
  /// Radius of the circular region kept around the last good fix. iOS reports a region reliably above ~100 m; 175 m
  /// is the middle of the 150-200 m the design asks for and wakes within a few hundred metres of walking.
  public static let regionRadiusMeters = 175.0
  /// Fixes less accurate than this do not move the region: a 2 km cell-tower fix would arm a useless circle.
  public static let maxRegionAccuracyMeters = 200.0
  /// Moving mode ends this long after the last real displacement.
  public static let idleTimeoutSeconds = 5.0 * 60
  /// A fix closer than this to the previous one is not displacement (GPS jitter while standing).
  public static let movementThresholdMeters = 30.0
  /// Continuous updates only fire after this much travel (battery: the GPS duty cycle follows it).
  public static let distanceFilterMeters = 75.0

  /// Wakers that mean "the phone is probably moving now". A plain fix or a launch does not by itself.
  public static func startsMovingMode(_ reason: WakeReason) -> Bool {
    switch reason {
    case .significantChange, .regionExit, .visitDeparture: return true
    // An arrival means the phone just stopped: report it, do not start the GPS.
    case .visitArrival, .launch, .fix: return false
    }
  }

  /// A region is armed (or re-armed) only around a fix good enough to be a place.
  public static func shouldArmRegion(accuracy: Double) -> Bool {
    accuracy >= 0 && accuracy <= maxRegionAccuracyMeters
  }

  /// A cached position older than this is not where the phone is: a region armed around it would fire a false exit.
  public static let maxRegionFixAgeSeconds = 120.0

  /// May a region be armed around a fix that is `ageSeconds` old? Fresh AND good enough to be a place.
  public static func canArmRegion(accuracy: Double, ageSeconds: Double) -> Bool {
    ageSeconds >= 0 && ageSeconds <= maxRegionFixAgeSeconds && shouldArmRegion(accuracy: accuracy)
  }

  /// Why moving mode should stop now, nil when it should keep running.
  /// - `lastMovementAt`: when the last fix that moved more than the threshold arrived (or the mode started).
  public static func stopReason(now: Double, lastMovementAt: Double, osSaysStationary: Bool) -> StopReason? {
    if osSaysStationary { return .stationary }
    if now - lastMovementAt >= idleTimeoutSeconds { return .idle }
    return nil
  }

  /// Great-circle distance in metres.
  public static func distanceMeters(_ a: LocationFix, _ b: LocationFix) -> Double {
    let rad = Double.pi / 180
    let dLat = (b.latitude - a.latitude) * rad
    let dLon = (b.longitude - a.longitude) * rad
    let h = pow(sin(dLat / 2), 2) + cos(a.latitude * rad) * cos(b.latitude * rad) * pow(sin(dLon / 2), 2)
    return 2 * 6_371_000 * asin(min(1, sqrt(h)))
  }

  /// Did the phone really move between two fixes? Only beyond the threshold AND beyond the noise of both fixes.
  public static func isMovement(from previous: LocationFix?, to next: LocationFix) -> Bool {
    guard let previous else { return true }
    let noise = max(0, previous.accuracy) / 2 + max(0, next.accuracy) / 2
    return distanceMeters(previous, next) > max(movementThresholdMeters, noise)
  }

  /// Log line: the mode and the reason, never a coordinate.
  public static func logLine(event: String, reason: String, moving: Bool) -> String {
    "[SignificantLocation] \(event) reason=\(reason) mode=\(moving ? "moving" : "waker")"
  }
}
