import Foundation

public enum ActionType: String, Equatable, CaseIterable {
  case delete = "DELETE"
  case markAsRead = "MARK_AS_READ"
  case openNotification = "OPEN_NOTIFICATION"
  case navigate = "NAVIGATE"
  case backgroundCall = "BACKGROUND_CALL"
  case snooze = "SNOOZE"
  case postpone = "POSTPONE"
  case webhook = "WEBHOOK"

  /// The compact numeric code the hub puts in the `t` field.
  public init?(code: Int) {
    switch code {
    case 1: self = .delete
    case 2: self = .markAsRead
    case 3: self = .openNotification
    case 4: self = .navigate
    case 5: self = .backgroundCall
    case 6: self = .snooze
    case 7: self = .postpone
    case 8: self = .webhook
    default: return nil
    }
  }

  /// These talk to the notification service's own API and need a bearer token.
  /// The three others work from the payload alone.
  public var requiresToken: Bool {
    switch self {
    case .delete, .markAsRead, .snooze, .postpone, .webhook: return true
    case .openNotification, .navigate, .backgroundCall: return false
    }
  }
}

/// `METHOD::URL`. The URL carries its own signature, which is the authority:
/// no token is added.
public struct BackgroundCall: Equatable {
  public static let allowedMethods: Set<String> = ["GET", "POST", "PUT", "PATCH", "DELETE"]

  public let method: String
  public let url: URL

  /// Splits on the FIRST `::` only: the rest is a URL and may itself contain
  /// `::` (an IPv6 literal such as `http://[::1]:8080/x`).
  public init?(value: String) {
    guard let separator = value.range(of: "::") else { return nil }
    let method = String(value[value.startIndex..<separator.lowerBound])
    let rawURL = String(value[separator.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
    guard BackgroundCall.allowedMethods.contains(method),
      let url = URL(string: rawURL),
      let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
      let host = url.host, !host.isEmpty
    else { return nil }
    self.method = method
    self.url = url
  }
}

/// What an action means once its value is read, before anything is executed.
public enum ResolvedAction: Equatable {
  case open(notificationId: String)
  case navigate(destination: String)
  case backgroundCall(BackgroundCall)
  /// A notification-service API action; only produced when a token is present.
  case api(type: ActionType, value: String)
  /// The action cannot run here; the reason is safe to log.
  case unavailable(Reason)

  public enum Reason: String, Equatable {
    case tokenRequired = "token-required"
    case malformedValue = "malformed-value"
    case missingValue = "missing-value"
  }
}

public struct ActionModel: Equatable {
  public let type: ActionType
  public let value: String?
  public let title: String?
  public let icon: String?
  public let destructive: Bool
  /// One flag for "needs the device unlocked". The hub sends
  /// `authenticationRequired`; an older `authRequired` is read as the same
  /// thing. Default false: a button the sender did not lock is not locked.
  public let authenticationRequired: Bool

  public init(
    type: ActionType, value: String?, title: String? = nil, icon: String? = nil,
    destructive: Bool = false, authenticationRequired: Bool = false
  ) {
    self.type = type
    self.value = value
    self.title = title
    self.icon = icon
    self.destructive = destructive
    self.authenticationRequired = authenticationRequired
  }

  /// Reads either the expanded (`type`/`value`) or the compact (`t`/`v`) form.
  /// A fixed-value type may omit its value; the hub drops it to save bytes.
  public init?(raw: [String: Any], notificationId: String?) {
    let type: ActionType
    if let name = raw["type"] as? String,
      let parsed = ActionType(rawValue: name.trimmingCharacters(in: .whitespacesAndNewlines).uppercased())
    {
      type = parsed
    } else if let code = (raw["t"] as? NSNumber)?.intValue, let parsed = ActionType(code: code) {
      type = parsed
    } else {
      return nil
    }

    var value = ActionModel.nonEmpty((raw["value"] as? String) ?? (raw["v"] as? String))
    if value == nil {
      switch type {
      case .openNotification: value = notificationId
      case .delete: value = "delete_notification"
      case .markAsRead: value = "mark_as_read_notification"
      default: break
      }
    }

    let flag = (raw["authenticationRequired"] as? Bool) ?? (raw["authRequired"] as? Bool) ?? false
    self.init(
      type: type, value: value,
      title: ActionModel.nonEmpty(raw["title"] as? String),
      icon: ActionModel.nonEmpty(raw["icon"] as? String),
      destructive: (raw["destructive"] as? Bool) ?? false,
      authenticationRequired: flag)
  }

  public func resolve(hasToken: Bool) -> ResolvedAction {
    if type.requiresToken && !hasToken { return .unavailable(.tokenRequired) }
    guard let value = value else {
      return .unavailable(.missingValue)
    }
    switch type {
    case .openNotification: return .open(notificationId: value)
    case .navigate: return .navigate(destination: value)
    case .backgroundCall:
      guard let call = BackgroundCall(value: value) else { return .unavailable(.malformedValue) }
      return .backgroundCall(call)
    case .delete, .markAsRead, .snooze, .postpone, .webhook: return .api(type: type, value: value)
    }
  }

  private static func nonEmpty(_ string: String?) -> String? {
    guard let trimmed = string?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
    return trimmed
  }
}
