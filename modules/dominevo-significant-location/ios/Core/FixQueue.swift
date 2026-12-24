import Foundation

/// One position the OS delivered. Plain values so it crosses to JS and to disk unchanged.
public struct LocationFix: Codable, Equatable {
  public let latitude: Double
  public let longitude: Double
  /// Horizontal accuracy in metres; negative means the OS has none.
  public let accuracy: Double
  /// Epoch milliseconds the OS took the fix.
  public let timestamp: Double

  public init(latitude: Double, longitude: Double, accuracy: Double, timestamp: Double) {
    self.latitude = latitude
    self.longitude = longitude
    self.accuracy = accuracy
    self.timestamp = timestamp
  }

  public var asDictionary: [String: Double] {
    ["latitude": latitude, "longitude": longitude, "accuracy": accuracy, "timestamp": timestamp]
  }
}

/// Where the queue and the "monitoring is on" flag live: `UserDefaults` in the app, a dictionary in tests.
public protocol KeyValueStore: AnyObject {
  func data(forKey key: String) -> Data?
  func set(_ data: Data?, forKey key: String)
  func bool(forKey key: String) -> Bool
  func set(_ value: Bool, forKey key: String)
}

/// Fixes the app was not running JS to receive (a background relaunch wakes native code first). Bounded: a long
/// offline stretch keeps the newest `capacity` fixes and drops the oldest first. JS copies
/// them all into its own trail on disk and only then discards them; the queue is never trimmed for any other reason.
public final class FixQueue {
  public static let capacity = 500
  private static let queueKey = "dominevo.significant-location.queue"
  private static let enabledKey = "dominevo.significant-location.enabled"

  private let store: KeyValueStore
  private let lock = NSLock()

  public init(store: KeyValueStore) {
    self.store = store
  }

  public var isEnabled: Bool {
    get { store.bool(forKey: Self.enabledKey) }
    set { store.set(newValue, forKey: Self.enabledKey) }
  }

  public func append(_ fix: LocationFix) {
    lock.lock()
    defer { lock.unlock() }
    var fixes = read()
    fixes.append(fix)
    if fixes.count > Self.capacity { fixes.removeFirst(fixes.count - Self.capacity) }
    write(fixes)
  }

  /// Everything queued, oldest first, left in place: the caller removes what it has sent with `discard(through:)`.
  public func peek() -> [LocationFix] {
    lock.lock()
    defer { lock.unlock() }
    return read()
  }

  /// Removes the fixes taken at or before `timestamp`; newer ones (arrived meanwhile) stay.
  public func discard(through timestamp: Double) {
    lock.lock()
    defer { lock.unlock() }
    let kept = read().filter { $0.timestamp > timestamp }
    write(kept)
  }

  /// Everything queued, oldest first; the queue is empty afterwards.
  public func drain() -> [LocationFix] {
    lock.lock()
    defer { lock.unlock() }
    let fixes = read()
    if !fixes.isEmpty { write([]) }
    return fixes
  }

  private func read() -> [LocationFix] {
    guard let data = store.data(forKey: Self.queueKey) else { return [] }
    // An unreadable queue is dropped, never thrown: a stale fix is worth nothing.
    return (try? JSONDecoder().decode([LocationFix].self, from: data)) ?? []
  }

  private func write(_ fixes: [LocationFix]) {
    store.set(fixes.isEmpty ? nil : try? JSONEncoder().encode(fixes), forKey: Self.queueKey)
  }
}
