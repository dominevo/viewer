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
  /// A rule button: `{t:'RULE', c:<code>}`, run by the hub's action route with the device credential.
  case rule = "RULE"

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
    case .openNotification, .navigate, .backgroundCall, .rule: return false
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
  /// A rule button: one POST to the hub's action route, with the device credential.
  case ruleAction(code: String)
  /// A notification-service API action; only produced when a token is present.
  case api(type: ActionType, value: String)
  /// A typed action answered by the hub's push-action route with the notification's capability.
  case hubAction(type: ActionType, minutes: Int?)
  /// The action cannot run here; the reason is safe to log.
  case unavailable(Reason)

  public enum Reason: String, Equatable {
    case tokenRequired = "token-required"
    case malformedValue = "malformed-value"
    case missingValue = "missing-value"
    case hubAccessRequired = "hub-access-required"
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
  /// A short typed action (`{"t":"SNOOZE","v":30}`): no URL, no title on the wire. It is answered by the hub with
  /// the notification's own capability, not with a stored token.
  public let typed: Bool
  /// The delay of a typed SNOOZE / POSTPONE.
  public let minutes: Int?
  /// The code of a rule button (`c` on the wire): which grant the hub holds for it.
  public let ruleCode: String?
  /// A Correct / Wrong answer about the detection (`verdict: true` on the wire). The app hides these buttons once it can
  /// draw the review panel; any other app and the watch keep them. Default false: a button the sender did not mark is not one.
  public let verdict: Bool
  /// What this rule button does to the alarm (`alarm` on the wire): the app draws it inside the notification. Nil for any other
  /// button, and for all of them when the hub sends no marker.
  public let alarm: AlarmMark?

  public init(
    type: ActionType, value: String?, title: String? = nil, icon: String? = nil,
    destructive: Bool = false, authenticationRequired: Bool = false, typed: Bool = false, minutes: Int? = nil,
    ruleCode: String? = nil, verdict: Bool = false, alarm: AlarmMark? = nil
  ) {
    self.alarm = alarm
    self.verdict = verdict
    self.ruleCode = ruleCode
    self.typed = typed
    self.minutes = minutes
    self.type = type
    self.value = value
    self.title = title
    self.icon = icon
    self.destructive = destructive
    self.authenticationRequired = authenticationRequired
  }

  /// Reads either the expanded (`type`/`value`) or the compact (`t`/`v`) form.
  /// A fixed-value type may omit its value; the hub drops it to save bytes.
  public init?(raw: [String: Any], notificationId: String?, language: String = ActionTitles.currentLanguage) {
    let type: ActionType
    var typed = false
    if (raw["t"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() == ActionType.rule.rawValue {
      // A rule button has no link: the code names the grant, the title and flags are the sender's.
      guard let code = raw["c"] as? String, HubRoute.isUsableCode(code),
        let title = ActionModel.nonEmpty(raw["title"] as? String)
      else { return nil }
      self.init(
        type: .rule, value: nil, title: title, icon: ActionModel.nonEmpty(raw["icon"] as? String),
        destructive: (raw["destructive"] as? Bool) ?? false,
        authenticationRequired: (raw["authenticationRequired"] as? Bool) ?? false, ruleCode: code,
        verdict: (raw["verdict"] as? Bool) ?? false, alarm: AlarmMark(raw: raw["alarm"]))
      return
    }
    if let name = raw["t"] as? String,
      let parsed = ActionType(rawValue: name.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()),
      ActionModel.typedTypes.contains(parsed)
    {
      type = parsed
      typed = true
    } else if let name = raw["type"] as? String,
      let parsed = ActionType(rawValue: name.trimmingCharacters(in: .whitespacesAndNewlines).uppercased())
    {
      type = parsed
    } else if let code = (raw["t"] as? NSNumber)?.intValue, let parsed = ActionType(code: code) {
      type = parsed
    } else {
      return nil
    }

    var value = ActionModel.nonEmpty((raw["value"] as? String) ?? (raw["v"] as? String))
    var minutes: Int?
    if typed, type == .snooze || type == .postpone {
      guard let parsed = ActionModel.minutes(raw["v"]), parsed > 0 else { return nil }
      minutes = parsed
    }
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
      title: ActionModel.nonEmpty(raw["title"] as? String)
        ?? (typed ? ActionTitles.title(for: type, minutes: minutes, language: language) : nil),
      icon: ActionModel.nonEmpty(raw["icon"] as? String),
      destructive: (raw["destructive"] as? Bool) ?? (typed && type == .delete),
      authenticationRequired: flag, typed: typed, minutes: minutes, verdict: (raw["verdict"] as? Bool) ?? false)
  }

  /// Types the hub may send by name; their titles are local.
  static let typedTypes: Set<ActionType> = [.snooze, .postpone, .delete, .markAsRead, .openNotification]

  private static func minutes(_ raw: Any?) -> Int? {
    if let number = raw as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID() { return number.intValue }
    return (raw as? String).flatMap { Int($0) }
  }

  public func resolve(hasToken: Bool, hasHubAccess: Bool = false) -> ResolvedAction {
    if type == .rule {
      return ruleCode.map { .ruleAction(code: $0) } ?? .unavailable(.missingValue)
    }
    if typed, type != .openNotification {
      return hasHubAccess ? .hubAction(type: type, minutes: minutes) : .unavailable(.hubAccessRequired)
    }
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
    case .rule: return .unavailable(.missingValue)
    }
  }

  private static func nonEmpty(_ string: String?) -> String? {
    guard let trimmed = string?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
    return trimmed
  }
}
