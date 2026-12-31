import Foundation

/// Which saved hubs may ring this phone (planning#1756). Kept where the call push handler reads it by itself: a push
/// that launches the app arrives before any JavaScript has run. A hub nobody is signed in on may not ring; its push
/// is still reported as a call, and ended at once.
public struct RingBarrier {
  private static let key = "push-kit.ring.silencedSlots"
  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
  }

  private var silenced: Set<String> { Set(defaults.stringArray(forKey: Self.key) ?? []) }

  public func setRinging(_ ringing: Bool, slot: PushSlot) {
    var slots = silenced
    if ringing { slots.remove(slot.id) } else { slots.insert(slot.id) }
    defaults.set(slots.sorted(), forKey: Self.key)
  }

  /// What JavaScript says of one hub; `hubKey` `nil` is the one slot of an earlier build.
  public func setAllowed(_ allowed: Bool, hubKey: String?) {
    setRinging(allowed, slot: hubKey.map { PushSlot.hub(key: $0) } ?? .legacy)
  }

  /// `nil`: nothing opened the push, so it names no hub; its own path reports and ends it.
  public func mayRing(_ slot: PushSlot?) -> Bool {
    guard let slot = slot else { return true }
    return !silenced.contains(slot.id)
  }
}
