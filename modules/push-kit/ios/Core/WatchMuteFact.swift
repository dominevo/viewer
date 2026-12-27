import Foundation

/// What may leave the system category: the mute durations (planning#1557), or every button (planning#1666). A paired Watch
/// builds its buttons from that category, so there it needs our app, in a version that draws the durations, or sets the whole
/// list, itself. The app writes what it knows in the shared store, the service extension reads it at every push. Not known, or
/// not known lately, is no.
public struct WatchMuteFact {
  /// What the watch app says of itself in its report to the phone; an older one does not.
  public static let reportKey = "drawsMutes"
  /// It also puts in the system's list, by itself, every button it does not draw (`WatchSystemList`).
  public static let buttonsKey = "setsButtons"
  /// Our watch app draws the durations.
  public static let drawnLifetime: TimeInterval = 7 * 24 * 3600
  /// No Watch is paired. Shorter: one can be paired while the app is not opened, and only the app sees it.
  public static let noWatchLifetime: TimeInterval = 24 * 3600

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).watchMutes"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  /// `report` is the last one the watch app sent. Only from an activated session: before that none of it is known.
  public func record(paired: Bool, installed: Bool, report: [String: Any], at date: Date = Date()) {
    func says(_ key: String) -> Bool { !paired || (installed && report[key] as? Bool == true) }
    defaults.set(
      ["draws": says(Self.reportKey), "sets": says(Self.buttonsKey), "paired": paired, "at": date.timeIntervalSince1970], forKey: key)
  }

  /// No Watch to lose a button of an empty category, or one whose app sets the list.
  public func watchSetsButtons(now: Date = Date()) -> Bool { isKnown("sets", now: now) }

  /// No Watch to lose the durations, or one whose app draws them.
  public func watchDraws(now: Date = Date()) -> Bool { isKnown("draws", now: now) }

  private func isKnown(_ answer: String, now: Date) -> Bool {
    guard let raw = defaults.dictionary(forKey: key), raw[answer] as? Bool == true, let at = raw["at"] as? Double else { return false }
    let lifetime = raw["paired"] as? Bool == true ? Self.drawnLifetime : Self.noWatchLifetime
    return abs(now.timeIntervalSince1970 - at) <= lifetime
  }
}
