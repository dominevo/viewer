import Foundation

/// "A notification could not be opened" — set by the service extension,
/// read by the app so it can offer to register the device again. It lives in
/// the shared UserDefaults suite; it holds a reason and a time, never content.
public struct DecryptionFailureFlag {
  public enum Reason: String, Equatable {
    case missingKey = "missing-key"
    case decryptFailed = "decrypt-failed"
  }

  public struct Record: Equatable {
    public let reason: Reason
    public let at: Date
  }

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).decryptionFailure"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public func set(_ reason: Reason, at date: Date = Date()) {
    defaults.set(["reason": reason.rawValue, "at": date.timeIntervalSince1970], forKey: key)
  }

  public func read() -> Record? {
    guard let raw = defaults.dictionary(forKey: key),
      let reason = (raw["reason"] as? String).flatMap(Reason.init(rawValue:)),
      let at = raw["at"] as? Double
    else { return nil }
    return Record(reason: reason, at: Date(timeIntervalSince1970: at))
  }

  public func clear() {
    defaults.removeObject(forKey: key)
  }
}
