import Foundation

/// The times this app asked the system not to suspend it yet. Each is given back exactly once: one that is not makes
/// the system end the app.
public final class WorkHolds<Token> {
  /// Asks the system; nil = refused. The closure is what the system calls shortly before the time is over.
  public typealias Begin = (@escaping () -> Void) -> Token?

  private let beginOne: Begin
  private let endOne: (Token) -> Void
  private let lock = NSLock()
  private var held: [Int: Token] = [:]
  private var last = 0

  public init(begin: @escaping Begin, end: @escaping (Token) -> Void) {
    beginOne = begin
    endOne = end
  }

  /// `onExpire` hears its id when the system's time is nearly over; the hold must then be ended soon.
  public func begin(onExpire: @escaping (Int) -> Void) -> Int? {
    lock.lock()
    last += 1
    let id = last
    lock.unlock()
    let token = beginOne { [weak self] in
      if self?.isHeld(id) == true { onExpire(id) }
    }
    guard let token else { return nil }
    lock.lock()
    held[id] = token
    lock.unlock()
    return id
  }

  public func end(_ id: Int) {
    lock.lock()
    let token = held.removeValue(forKey: id)
    lock.unlock()
    if let token { endOne(token) }
  }

  private func isHeld(_ id: Int) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return held[id] != nil
  }
}
