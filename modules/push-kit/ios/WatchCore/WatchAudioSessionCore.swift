import Foundation

/// What the platform session does for `WatchAudioSessionCore`; the watch app backs it with `AVAudioSession`.
public protocol WatchAudioSessionDriver: AnyObject {
  func activate() throws
  func deactivate()
}

/// The holder bookkeeping of the live view's one audio session. The session is activated by the first holder and
/// deactivated with the last; a system interruption deactivates it behind the holders' back, so `active` is cleared
/// there and the next `acquire` (or the interruption's end) activates it again.
public final class WatchAudioSessionCore {
  private let driver: WatchAudioSessionDriver
  private let lock = NSLock()
  private var holders = Set<String>()
  private var active = false

  public init(driver: WatchAudioSessionDriver) { self.driver = driver }

  public var holderCount: Int { lock.withLock { holders.count } }
  public var isActive: Bool { lock.withLock { active } }

  /// Adds the holder and makes sure the session is active, also when another holder already holds it but an
  /// interruption deactivated it. A failed activation leaves no trace of the holder.
  public func acquire(_ holder: String) throws {
    try lock.withLock {
      let added = holders.insert(holder).inserted
      guard !active else { return }
      do {
        try driver.activate()
        active = true
      } catch {
        if added { holders.remove(holder) }
        throw error
      }
    }
  }

  /// One holder per model INSTANCE: two models of the same camera (a replaced screen) must not share a name, or the old
  /// one's `deinit` would release the new one's hold.
  public static func token(_ kind: String, deviceId: Int) -> String { "\(kind)-\(deviceId)-\(UUID().uuidString)" }

  /// True when no holder other than `holder` exists, so a page may set its own category without upsetting a live view.
  public func canAdopt(_ holder: String) -> Bool {
    lock.withLock { holders.subtracting([holder]).isEmpty }
  }

  /// A holder whose own code already activated the session (the audio debug page picks its own category). Refused
  /// (false, nothing changed) while another holder exists.
  @discardableResult
  public func adopt(_ holder: String) -> Bool {
    lock.withLock {
      guard holders.subtracting([holder]).isEmpty else { return false }
      holders.insert(holder)
      active = true
      return true
    }
  }

  public func release(_ holder: String) {
    lock.withLock {
      guard holders.remove(holder) != nil, holders.isEmpty, active else { return }
      active = false
      driver.deactivate()
    }
  }

  /// The system took the session away (a call, an alarm).
  public func interruptionBegan() {
    lock.withLock { active = false }
  }

  /// The interruption is over: holders that are still there get their session back. False when nothing was done or
  /// the activation failed.
  @discardableResult
  public func interruptionEnded() -> Bool {
    lock.withLock {
      guard !holders.isEmpty, !active else { return false }
      do {
        try driver.activate()
        active = true
        return true
      } catch {
        return false
      }
    }
  }
}
