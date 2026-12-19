import Foundation

/// What the last primary action a widget ran came to, kept in the shared UserDefaults suite so the app's diagnostics
/// can show a tap that did nothing. It holds a result and a reason code, never content.
public struct WidgetActionOutcomeFlag {
  public enum Outcome: String, Equatable {
    case done
    case needsApp = "needs-app"
    case refused
    case unavailable
  }

  public struct Record: Equatable {
    public let outcome: Outcome
    /// The hub's refusal reason (`refused` only).
    public let reason: String?
    public let at: Date
  }

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).widget.lastActionOutcome"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public func set(_ outcome: Outcome, reason: String? = nil, at date: Date = Date()) {
    var raw: [String: Any] = ["outcome": outcome.rawValue, "at": date.timeIntervalSince1970]
    if let reason { raw["reason"] = reason }
    defaults.set(raw, forKey: key)
  }

  public func read() -> Record? {
    guard let raw = defaults.dictionary(forKey: key),
      let outcome = (raw["outcome"] as? String).flatMap(Outcome.init(rawValue:)),
      let at = raw["at"] as? Double
    else { return nil }
    return Record(outcome: outcome, reason: raw["reason"] as? String, at: Date(timeIntervalSince1970: at))
  }

  public func clear() { defaults.removeObject(forKey: key) }
}
