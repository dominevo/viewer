import Foundation

/// The rules every lookup of a configuration's picks shares (planning#1443). The system asks a widget's entity queries
/// before every timeline, so whatever such a query asks of the hub is bounded in time, and what it learned (the hub
/// names no such pick, or it did not answer) is remembered by the process for a while instead of being asked again on
/// every redraw.
public enum HubLookup {
  /// The most one lookup may wait for the hub.
  public static let bound: TimeInterval = 3
  /// How long what the hub said of an asked pick (its name, or that it names none) is believed without asking again.
  public static let missWindow: TimeInterval = 300
  /// How long a lookup the hub did not answer is left alone, so an unreachable hub is not waited for on every redraw.
  public static let retryWindow: TimeInterval = 60
  /// A line a lookup would write on every redraw is written once per this long.
  public static let logWindow: TimeInterval = 300

  /// `work`'s answer, or nil once `seconds` have passed. A request's own timeout only bounds the wait between two bytes,
  /// so the bound is kept here. `work` is cancelled at the bound and is NOT awaited: the caller is answered on time even
  /// when the transport ignores cancellation, and whatever `work` still does afterwards happens on its own.
  public static func bounded<Answer>(_ seconds: TimeInterval, _ work: @escaping () async -> Answer) async -> Answer? {
    let once = Once<Answer>()
    return await withCheckedContinuation { (continuation: CheckedContinuation<Answer?, Never>) in
      once.arm(continuation)
      let working = Task { once.finish(await work()) }
      let timer = Task {
        try? await Task.sleep(nanoseconds: UInt64(max(0, seconds) * 1_000_000_000))
        guard !Task.isCancelled else { return }
        once.finish(nil)
        working.cancel()
      }
      once.onFinish { timer.cancel() }
    }
  }

  /// Resumes one continuation once, with whichever of the answer and the bound comes first.
  private final class Once<Answer>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<Answer?, Never>?
    private var finished = false
    private var after: (() -> Void)?

    func arm(_ continuation: CheckedContinuation<Answer?, Never>) {
      lock.lock()
      self.continuation = continuation
      lock.unlock()
    }

    func onFinish(_ run: @escaping () -> Void) {
      lock.lock()
      let already = finished
      if !already { after = run }
      lock.unlock()
      if already { run() }
    }

    func finish(_ answer: Answer?) {
      lock.lock()
      let waiting = continuation
      let run = after
      continuation = nil
      after = nil
      finished = true
      lock.unlock()
      waiting?.resume(returning: answer)
      run?()
    }
  }
}

/// What this process remembers of its lookups, by key, each for a bounded time: a pick the hub does not name, a hub that
/// did not answer, a line already written. Nothing here is a hub's data, and nothing outlives the process.
public final class HubLookupGate: @unchecked Sendable {
  /// The one the widget extension's entity queries share.
  public static let process = HubLookupGate()

  private let lock = NSLock()
  private var until: [String: Date] = [:]

  public init() {}

  /// Whether `key` is still held at `now`.
  public func holds(_ key: String, now: Date) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard let end = until[key] else { return false }
    if now < end { return true }
    until[key] = nil
    return false
  }

  public func hold(_ key: String, until end: Date) {
    lock.lock()
    until[key] = end
    lock.unlock()
  }

  /// True once per `window` and key: for a line that would otherwise be written on every redraw.
  public func due(_ key: String, now: Date, window: TimeInterval = HubLookup.logWindow) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if let end = until[key], now < end { return false }
    until[key] = now.addingTimeInterval(window)
    return true
  }
}

/// The hub calendars a configuration names, for its lookup (the picker opened by a person reads the hub as ever).
public enum CalendarPickLookup {
  public struct Answer: Equatable, Sendable {
    public let calendars: [CalendarInfo]
    /// True when the list is the hub's word on these picks (it names them all, or the hub answered and names fewer): a
    /// pick it does not hold is then gone. False when the hub could not be asked: such a pick keeps its id.
    public let complete: Bool
  }

  /// The list last read when it names every pick, whatever its age. Otherwise ONE bounded read of the hub (`read`: its
  /// calendars, nil when it did not answer), not repeated while the process remembers the outcome: a pick the hub does
  /// not list for `missWindow`, an unanswered read for `retryWindow`.
  public static func calendars(
    naming identifiers: [String], file: CalendarCacheFile, gate: HubLookupGate, now: Date = Date(),
    bound: TimeInterval = HubLookup.bound, read: @escaping () async -> [CalendarInfo]?
  ) async -> Answer {
    if let held = file.heldCalendars(naming: identifiers) { return Answer(calendars: held, complete: true) }
    let slot = file.slot ?? ""
    if gate.holds("calendars-miss:" + slot, now: now) {
      // A file emptied since the miss (signed out and in again) holds no hub's word on any pick.
      return Answer(calendars: file.calendars, complete: file.calendarsUpdatedAt != nil)
    }
    if gate.holds("calendars-retry:" + slot, now: now) { return Answer(calendars: file.calendars, complete: false) }
    guard let fresh = await HubLookup.bounded(bound, read) ?? nil else {
      gate.hold("calendars-retry:" + slot, until: now.addingTimeInterval(HubLookup.retryWindow))
      return Answer(calendars: file.calendars, complete: false)
    }
    let known = Set(fresh.map(\.id))
    if !identifiers.allSatisfy(known.contains) {
      gate.hold("calendars-miss:" + slot, until: now.addingTimeInterval(HubLookup.missWindow))
    }
    return Answer(calendars: fresh, complete: true)
  }
}
