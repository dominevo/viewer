import Foundation

/// The one bounded moment the delivery of a notification waits, once its still is done, for the small reads that run beside
/// it (the device controls, the content area). It is shared: every read still running is inside the same wait, so two slow
/// reads cost what one does, never more than `ControlsPreview.Budget.joinGrace`. The wait ends as soon as the last of them
/// has ended, however it ended. Past it the delivery goes on, and each read still running is told.
public final class DeliveryGrace {
  private struct Read {
    let startedAt: Date
    let onExpiry: (TimeInterval) -> Void
  }

  private let now: () -> Date
  private let lock = NSLock()
  private var running: [Int: Read] = [:]
  private var begun = 0
  private var waiter: CheckedContinuation<Void, Never>?

  public init(now: @escaping () -> Date = Date.init) { self.now = now }

  /// A read started. The caller calls the returned closure when it ended, once what it stores is stored. `onExpiry` runs
  /// instead, before the delivery goes on, when the wait (its length is given) is over first.
  public func begin(onExpiry: @escaping (TimeInterval) -> Void) -> () -> Void {
    lock.lock()
    defer { lock.unlock() }
    begun += 1
    let id = begun
    running[id] = Read(startedAt: now(), onExpiry: onExpiry)
    return { self.finish(id) }
  }

  private func finish(_ id: Int) {
    lock.lock()
    running[id] = nil
    let pending = running.isEmpty ? waiter : nil
    if pending != nil { waiter = nil }
    lock.unlock()
    pending?.resume()
  }

  /// Returns when no read is running, or when the wait is over. `extensionElapsed` is how long the extension has been
  /// running: short of time, it returns at once.
  public func join(extensionElapsed: TimeInterval) async {
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      lock.lock()
      let moment = now()
      let wait = running.values.map {
        ControlsPreview.Budget.joinWait(readElapsed: moment.timeIntervalSince($0.startedAt), extensionElapsed: extensionElapsed)
      }.max() ?? 0
      waiter = continuation
      lock.unlock()
      guard wait > 0 else { return expire(after: 0) }
      DispatchQueue.global().asyncAfter(deadline: .now() + wait) { self.expire(after: wait) }
    }
  }

  private func expire(after wait: TimeInterval) {
    lock.lock()
    guard let pending = waiter else { return lock.unlock() }
    waiter = nil
    let late = running.values
    running = [:]
    lock.unlock()
    for read in late { read.onExpiry(wait) }
    pending.resume()
  }
}
