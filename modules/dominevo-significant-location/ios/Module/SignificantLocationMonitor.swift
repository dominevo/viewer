import CoreLocation
import Foundation

/// `UserDefaults` behind the core's store protocol; a wrapper, so no overload of `set` can recurse into itself.
private final class DefaultsStore: KeyValueStore {
  private let defaults = UserDefaults.standard
  func data(forKey key: String) -> Data? { defaults.data(forKey: key) }
  func set(_ data: Data?, forKey key: String) { defaults.set(data, forKey: key) }
  func bool(forKey key: String) -> Bool { defaults.bool(forKey: key) }
  func set(_ value: Bool, forKey key: String) { defaults.set(value, forKey: key) }
}

/// Adaptive location tracking (planning#1317), all on the main queue.
///
/// Three cheap WAKERS survive app termination: significant-change, one circular region (~175 m) around the last
/// good fix that is re-armed on every exit and from every good fix, and visits (arrival and departure). A waker
/// that says "the phone is moving" starts MOVING MODE: continuous updates with the background grant and NO blue
/// indicator, a 75 m distance filter and `pausesLocationUpdatesAutomatically` so the OS powers the GPS down on its
/// own. Moving mode ends when the OS pauses the updates or no real displacement came for a few minutes; the
/// wakers stay. Every fix goes through `onFix` (JS listening) or the on-disk `FixQueue` (JS not running).
///
/// iOS relaunches a terminated app for a waker, but delivers only to a manager created (with a delegate) during
/// that launch, so the app delegate subscriber calls `resumeIfEnabled()` before any JS runs. A deployment target of
/// iOS 15.1 rules out `CLLocationUpdate.liveUpdates` (iOS 17) as the only path, and a second code path for 17+ would
/// double the surface for no battery gain the pause logic below does not already give.
final class SignificantLocationMonitor: NSObject, CLLocationManagerDelegate {
  static let shared = SignificantLocationMonitor()

  private static let regionIdentifier = "dominevo.adaptive-region"

  private let queue = FixQueue(store: DefaultsStore())
  private var manager: CLLocationManager?
  private var moving = false
  private var lastFix: LocationFix?
  private var lastMovementAt = Date.distantPast
  private var regionCenter: LocationFix?
  private var idleTimer: Timer?
  /// Set while JS listens; a fix is then handed over instead of queued.
  var onFix: ((LocationFix) -> Void)?

  var isMonitoring: Bool { queue.isEnabled }

  func start() {
    queue.isEnabled = true
    attach(reason: .launch)
  }

  func stop() {
    queue.isEnabled = false
    DispatchQueue.main.async {
      self.stopMovingMode(.disabled)
      guard let manager = self.manager else { return }
      manager.stopMonitoringSignificantLocationChanges()
      manager.stopMonitoringVisits()
      for region in manager.monitoredRegions where region.identifier == Self.regionIdentifier {
        manager.stopMonitoring(for: region)
      }
      self.regionCenter = nil
      self.log("stop", reason: StopReason.disabled.rawValue)
      self.manager = nil
    }
  }

  func resumeIfEnabled() {
    if queue.isEnabled { attach(reason: .launch) }
  }

  func drain() -> [LocationFix] { queue.drain() }
  func peek() -> [LocationFix] { queue.peek() }
  func discard(through timestamp: Double) { queue.discard(through: timestamp) }

  // MARK: wakers

  private func attach(reason: WakeReason) {
    DispatchQueue.main.async {
      guard CLLocationManager.significantLocationChangeMonitoringAvailable() else { return }
      let manager = self.manager ?? CLLocationManager()
      manager.delegate = self
      manager.allowsBackgroundLocationUpdates = false
      manager.showsBackgroundLocationIndicator = false
      self.manager = manager
      manager.startMonitoringSignificantLocationChanges()
      manager.startMonitoringVisits()
      // The OS keeps a region across launches; only a missing one is armed, from the last position it knows.
      let armed = manager.monitoredRegions.contains { $0.identifier == Self.regionIdentifier }
      // `manager.location` can be a cached position from hours ago; only a recent, accurate one is a place to arm.
      if !armed, let location = manager.location,
        MovingPolicy.canArmRegion(accuracy: location.horizontalAccuracy, ageSeconds: -location.timestamp.timeIntervalSinceNow)
      {
        self.armRegion(around: Self.fix(from: location))
      }
      self.log("wakers-on", reason: reason.rawValue)
    }
  }

  /// One circular region around `fix`, replacing the previous one. Skipped for a fix too coarse to be a place, and
  /// for one that has not left the current circle's centre (no churn while standing still).
  private func armRegion(around fix: LocationFix) {
    guard let manager, MovingPolicy.shouldArmRegion(accuracy: fix.accuracy) else { return }
    if let center = regionCenter, !MovingPolicy.isMovement(from: center, to: fix) { return }
    for region in manager.monitoredRegions where region.identifier == Self.regionIdentifier {
      manager.stopMonitoring(for: region)
    }
    let radius = min(MovingPolicy.regionRadiusMeters, manager.maximumRegionMonitoringDistance)
    let region = CLCircularRegion(
      center: CLLocationCoordinate2D(latitude: fix.latitude, longitude: fix.longitude),
      radius: radius,
      identifier: Self.regionIdentifier
    )
    region.notifyOnEntry = false
    region.notifyOnExit = true
    manager.startMonitoring(for: region)
    regionCenter = fix
    log("region-armed", reason: WakeReason.fix.rawValue)
  }

  private func wake(_ reason: WakeReason) {
    log("wake", reason: reason.rawValue)
    if MovingPolicy.startsMovingMode(reason) { startMovingMode(reason) }
  }

  // MARK: moving mode

  private func startMovingMode(_ reason: WakeReason) {
    guard let manager, !moving else { return }
    moving = true
    lastMovementAt = Date()
    manager.activityType = .otherNavigation
    manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    manager.distanceFilter = MovingPolicy.distanceFilterMeters
    manager.pausesLocationUpdatesAutomatically = true
    manager.allowsBackgroundLocationUpdates = true
    manager.showsBackgroundLocationIndicator = false
    manager.startUpdatingLocation()
    idleTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in self?.checkIdle(osSaysStationary: false) }
    log("moving-start", reason: reason.rawValue)
  }

  private func stopMovingMode(_ reason: StopReason) {
    guard moving, let manager else { return }
    moving = false
    idleTimer?.invalidate()
    idleTimer = nil
    manager.stopUpdatingLocation()
    manager.allowsBackgroundLocationUpdates = false
    log("moving-stop", reason: reason.rawValue)
  }

  private func checkIdle(osSaysStationary: Bool) {
    guard moving else { return }
    if let reason = MovingPolicy.stopReason(
      now: Date().timeIntervalSince1970, lastMovementAt: lastMovementAt.timeIntervalSince1970, osSaysStationary: osSaysStationary
    ) {
      stopMovingMode(reason)
    }
  }

  // MARK: fixes

  private static func fix(from location: CLLocation) -> LocationFix {
    LocationFix(
      latitude: location.coordinate.latitude,
      longitude: location.coordinate.longitude,
      accuracy: location.horizontalAccuracy,
      timestamp: location.timestamp.timeIntervalSince1970 * 1000
    )
  }

  private func deliver(_ fix: LocationFix) {
    // Before anything else: the app may be suspended within seconds, and the report has yet to be sent.
    AppWork.shared.holdForWake()
    if MovingPolicy.isMovement(from: lastFix, to: fix) { lastMovementAt = Date() }
    lastFix = fix
    if let handler = onFix { handler(fix) } else { queue.append(fix) }
    armRegion(around: fix)
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    // Every location is kept (a moving-mode batch has several); the newest decides the region and the waker.
    for location in locations { deliver(Self.fix(from: location)) }
    if !moving { wake(.significantChange) }
    checkIdle(osSaysStationary: false)
  }

  func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
    guard region.identifier == Self.regionIdentifier else { return }
    // The next fix re-arms the circle around the new spot.
    regionCenter = nil
    wake(.regionExit)
  }

  func locationManager(_ manager: CLLocationManager, didVisit visit: CLVisit) {
    let arrived = visit.departureDate == Date.distantFuture
    let at = arrived ? visit.arrivalDate : visit.departureDate
    let stamp = at == Date.distantPast ? Date() : at
    deliver(LocationFix(
      latitude: visit.coordinate.latitude,
      longitude: visit.coordinate.longitude,
      accuracy: visit.horizontalAccuracy,
      timestamp: stamp.timeIntervalSince1970 * 1000
    ))
    wake(arrived ? .visitArrival : .visitDeparture)
  }

  func locationManagerDidPauseLocationUpdates(_ manager: CLLocationManager) {
    // The OS decided the phone stopped: its own stationary signal.
    checkIdle(osSaysStationary: true)
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // Nothing to do: the OS keeps monitoring; a transient failure carries no position.
  }

  private func log(_ event: String, reason: String) {
    NSLog("%@", MovingPolicy.logLine(event: event, reason: reason, moving: moving))
  }
}
