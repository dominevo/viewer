import Foundation

/// The local, localised title of a typed action; the hub sends none.
public enum ActionTitles {
  public static var currentLanguage: String { Locale.preferredLanguages.first ?? "en" }

  public static func title(for type: ActionType, minutes: Int?, language: String) -> String? {
    let it = language.lowercased().hasPrefix("it")
    switch type {
    case .snooze: return "\(it ? "Posticipa" : "Snooze") \(duration(minutes ?? 0))"
    case .postpone: return "\(it ? "Rimanda" : "Postpone") \(duration(minutes ?? 0))"
    case .delete: return it ? "Elimina" : "Delete"
    case .markAsRead: return it ? "Segna come letto" : "Mark as read"
    case .openNotification: return it ? "Apri" : "Open"
    default: return nil
    }
  }

  /// "30 min", "2 h", "1 h 30 min".
  static func duration(_ minutes: Int) -> String {
    guard minutes >= 60 else { return "\(minutes) min" }
    let (hours, rest) = minutes.quotientAndRemainder(dividingBy: 60)
    return rest == 0 ? "\(hours) h" : "\(hours) h \(rest) min"
  }
}

/// The hub route a typed action is posted to.
public enum PushActionRoute {
  /// Pending the hub route: the path is not final until the hub ships it.
  public static let path = "/api/push/action"
}
