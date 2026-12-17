import Foundation

/// What the phone does with a message from the watch while JavaScript may not be listening (planning#1242 S2). The
/// session delivers on its own queue, possibly before the app's JS has subscribed (the phone app woken in the
/// background to receive a guaranteed transfer). A favourites edit is held, in order, until a listener attaches and
/// then handed over at once; any other message is passed on only while someone listens (the pairing outcome is awaited
/// by a live screen, and a late one means nothing). Both sides take the lock: the session calls on one queue, the
/// module attaches on another.
public final class WatchEditRelay {
  public static let editKind = "watch-fav-edit"
  /// Edits held while no one listens. A watch that queues more than this without the phone ever opening is dropped
  /// oldest first: the watch drops an unacknowledged edit after a week anyway.
  public static let maxHeld = 64

  private let lock = NSLock()
  private var listener: (([String: Any]) -> Void)?
  private var held: [[String: Any]] = []

  public init() {}

  public var isListening: Bool { lock.withLock { listener != nil } }

  /// A message from the watch.
  public func deliver(_ body: [String: Any]) {
    let target: (([String: Any]) -> Void)? = lock.withLock {
      if listener == nil, body["kind"] as? String == Self.editKind {
        held.append(body)
        if held.count > Self.maxHeld { held.removeFirst(held.count - Self.maxHeld) }
      }
      return listener
    }
    target?(body)
  }

  /// JavaScript started observing: held edits are handed over first, in arrival order, then new ones go straight through.
  public func attach(_ next: @escaping ([String: Any]) -> Void) {
    // Under the lock, so an edit arriving meanwhile cannot overtake a held one (order matters per device). `next` only
    // forwards to JavaScript and never calls back in.
    lock.withLock {
      listener = next
      let flushed = held
      held = []
      flushed.forEach(next)
    }
  }

  /// JavaScript stopped observing: what arrives next is held again.
  public func detach() {
    lock.withLock { listener = nil }
  }
}
