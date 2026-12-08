import Foundation

/// "Open the app here" — written by an extension or the app-side delegate,
/// consumed once by the JS side. It lives in the shared UserDefaults suite and
/// carries a destination and a time, nothing else.
public struct PendingIntent: Equatable {
  /// Where to go; nil means "just open the app".
  public let url: String?
  public let notificationId: String?
  /// The system request identifier of the notification that produced it; the JS side
  /// applies the intent only to the response of that same notification.
  public let requestIdentifier: String?
  /// The action that wrote it. Whoever sees the same action for the same request again
  /// (the app, after the extension forwarded it) finds it handled and does not write twice.
  public let handledAction: String?
  public let at: Date

  public init(url: String?, notificationId: String?, requestIdentifier: String? = nil, handledAction: String? = nil, at: Date) {
    self.url = url
    self.notificationId = notificationId
    self.requestIdentifier = requestIdentifier
    self.handledAction = handledAction
    self.at = at
  }
}

public struct PendingIntentStore {
  /// An intent nobody consumed within this window is stale (the app never
  /// opened); acting on it later would navigate the user somewhere unasked.
  public static let timeToLive: TimeInterval = 120

  private let defaults: UserDefaults
  private let key: String

  public init(defaults: UserDefaults, servicePrefix: String) {
    self.defaults = defaults
    self.key = "\(servicePrefix).pendingIntent"
  }

  public init?(config: PushKitConfig) {
    guard let defaults = UserDefaults(suiteName: config.appGroup) else { return nil }
    self.init(defaults: defaults, servicePrefix: config.servicePrefix)
  }

  public func write(_ intent: PendingIntent) {
    var entry: [String: Any] = ["at": intent.at.timeIntervalSince1970]
    if let url = intent.url { entry["url"] = url }
    if let id = intent.notificationId { entry["nid"] = id }
    if let rid = intent.requestIdentifier { entry["rid"] = rid }
    if let action = intent.handledAction { entry["act"] = action }
    defaults.set(entry, forKey: key)
  }

  /// Reads without removing; a stale or unreadable entry is none.
  public func peek(now: Date = Date()) -> PendingIntent? {
    guard let raw = defaults.dictionary(forKey: key), let at = raw["at"] as? Double else { return nil }
    let written = Date(timeIntervalSince1970: at)
    guard now.timeIntervalSince(written) <= PendingIntentStore.timeToLive else { return nil }
    return PendingIntent(
      url: raw["url"] as? String, notificationId: raw["nid"] as? String, requestIdentifier: raw["rid"] as? String,
      handledAction: raw["act"] as? String, at: written)
  }

  /// Reads AND removes. A stale or unreadable entry is removed and reported as none.
  public func consume(now: Date = Date()) -> PendingIntent? {
    defer { defaults.removeObject(forKey: key) }
    guard let raw = defaults.dictionary(forKey: key), let at = raw["at"] as? Double else { return nil }
    let written = Date(timeIntervalSince1970: at)
    guard now.timeIntervalSince(written) <= PendingIntentStore.timeToLive else { return nil }
    return PendingIntent(
      url: raw["url"] as? String, notificationId: raw["nid"] as? String, requestIdentifier: raw["rid"] as? String,
      handledAction: raw["act"] as? String, at: written)
  }
}
