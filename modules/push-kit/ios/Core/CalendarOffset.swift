import Foundation

/// How far a widget configuration was moved from the current period, and when it was last tapped. The offset is a
/// held state, not a preference: it lapses five minutes after the last tap and always at local midnight, so a widget
/// never stays on last week.
public struct CalendarOffsetState: Codable, Equatable, Sendable {
  public static let lifetime: TimeInterval = 5 * 60

  /// A timeline built this soon after a tap is the arrow's own reload: somebody is looking at the widget.
  public static let tapWindow: TimeInterval = 15
  /// When the period a tap drew from the cache (or without its neighbours) is read again: past the tap window, so that
  /// refresh is a regular one.
  public static let followUpDelay: TimeInterval = 20

  public let offset: Int
  public let tappedAt: Date

  public init(offset: Int, tappedAt: Date) {
    self.offset = offset
    self.tappedAt = tappedAt
  }

  /// When the offset lapses: five minutes after the tap, or the local midnight after it when that comes first.
  public func expiry(calendar: Calendar) -> Date {
    let midnight = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: tappedAt)) ?? .distantFuture
    return min(tappedAt.addingTimeInterval(Self.lifetime), midnight)
  }

  public func isTapReload(at now: Date) -> Bool { now.timeIntervalSince(tappedAt) < Self.tapWindow }

  public func isExpired(at now: Date, calendar: Calendar) -> Bool { now >= expiry(calendar: calendar) }

  /// The offset to draw now: zero once it lapsed.
  public func effectiveOffset(at now: Date, calendar: Calendar) -> Int {
    isExpired(at: now, calendar: calendar) ? 0 : offset
  }

  /// The state after a tap of `delta` periods (0 asks for the current period: "Today"). A lapsed state counts as zero, so
  /// a tap after the lapse moves from the current period, never from where the widget used to be. Returning to zero keeps a
  /// state of offset 0 with the tap time, so that reload is an after-tap one too; a zero state draws exactly as none.
  public static func tapped(_ state: CalendarOffsetState?, delta: Int?, at now: Date, calendar: Calendar) -> CalendarOffsetState {
    guard let delta else { return CalendarOffsetState(offset: 0, tappedAt: now) }
    let base = state?.effectiveOffset(at: now, calendar: calendar) ?? 0
    return CalendarOffsetState(offset: base + delta, tappedAt: now)
  }

  /// When the widget asks to be reloaded: the regular time, or sooner (`followUpDelay`) while a period was drawn from an old
  /// cache or a neighbour is still unread.
  public static func nextReload(regular: Date, now: Date, refreshPending: Bool) -> Date {
    refreshPending ? min(regular, now.addingTimeInterval(followUpDelay)) : regular
  }
}

/// The offsets, per configuration key, in the shared UserDefaults suite (the widget extension and its App Intent run in
/// processes that do not share memory).
public struct CalendarOffsetStore {
  private let defaults: UserDefaults
  private let prefix: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.prefix = "\(servicePrefix).calendar.offset."
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public func state(for key: String) -> CalendarOffsetState? {
    (defaults.data(forKey: prefix + key)).flatMap { try? JSONDecoder().decode(CalendarOffsetState.self, from: $0) }
  }

  /// A lapsed state reads as no state.
  public func effective(for key: String, now: Date, calendar: Calendar) -> CalendarOffsetState? {
    state(for: key).flatMap { $0.isExpired(at: now, calendar: calendar) ? nil : $0 }
  }

  public func apply(key: String, delta: Int?, now: Date, calendar: Calendar) {
    let next = CalendarOffsetState.tapped(state(for: key), delta: delta, at: now, calendar: calendar)
    if let data = try? JSONEncoder().encode(next) { defaults.set(data, forKey: prefix + key) }
  }
}
