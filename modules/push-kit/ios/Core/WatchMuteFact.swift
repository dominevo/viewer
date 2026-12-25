import Foundation

/// Whether the mute durations may leave the system category (planning#1557). A paired Watch builds its buttons from that
/// category, so there it needs our app, in a version that draws the durations itself. The app writes what it knows in the
/// shared store, the service extension reads it at every push. Not known, or not known lately, is no.
public struct WatchMuteFact {
  /// What the watch app says of itself in its report to the phone; an older one does not.
  public static let reportKey = "drawsMutes"
  /// A Watch can be paired while the app is not opened, and only the app sees it.
  public static let lifetime: TimeInterval = 7 * 24 * 3600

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
    let draws = !paired || (installed && report[Self.reportKey] as? Bool == true)
    defaults.set(["draws": draws, "at": date.timeIntervalSince1970], forKey: key)
  }

  /// No Watch to lose the durations, or one whose app draws them.
  public func watchDraws(now: Date = Date()) -> Bool {
    guard let raw = defaults.dictionary(forKey: key), raw["draws"] as? Bool == true, let at = raw["at"] as? Double else { return false }
    return abs(now.timeIntervalSince1970 - at) <= Self.lifetime
  }
}
