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

/// Owns the one `CLLocationManager` doing significant-change monitoring.
///
/// iOS relaunches a terminated app in the background for a significant change, but only delivers the fix to a
/// location manager created (with a delegate) during that launch. So the app delegate subscriber calls
/// `resumeIfEnabled()` at launch, before any JS runs. A fix goes to JS when a listener is attached; otherwise it is
/// queued on disk and JS drains it at startup.
final class SignificantLocationMonitor: NSObject, CLLocationManagerDelegate {
  static let shared = SignificantLocationMonitor()

  private let queue = FixQueue(store: DefaultsStore())
  private var manager: CLLocationManager?
  /// Set while JS listens; a fix is then handed over instead of queued.
  var onFix: ((LocationFix) -> Void)?

  var isMonitoring: Bool { queue.isEnabled }

  func start() {
    queue.isEnabled = true
    attach()
  }

  func stop() {
    queue.isEnabled = false
    DispatchQueue.main.async {
      self.manager?.stopMonitoringSignificantLocationChanges()
      self.manager = nil
    }
  }

  func resumeIfEnabled() {
    if queue.isEnabled { attach() }
  }

  func drain() -> [LocationFix] { queue.drain() }

  private func attach() {
    DispatchQueue.main.async {
      guard CLLocationManager.significantLocationChangeMonitoringAvailable() else { return }
      let manager = self.manager ?? CLLocationManager()
      manager.delegate = self
      manager.allowsBackgroundLocationUpdates = false
      self.manager = manager
      manager.startMonitoringSignificantLocationChanges()
    }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let location = locations.last else { return }
    let fix = LocationFix(
      latitude: location.coordinate.latitude,
      longitude: location.coordinate.longitude,
      accuracy: location.horizontalAccuracy,
      timestamp: location.timestamp.timeIntervalSince1970 * 1000
    )
    if let handler = onFix { handler(fix) } else { queue.append(fix) }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // Nothing to do: the OS keeps monitoring; a transient failure carries no position.
  }
}
