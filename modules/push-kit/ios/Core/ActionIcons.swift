import Foundation
import UserNotifications

/// The SF Symbol an action button shows in the notification's action menu (iOS 15+).
public enum ActionIcons {
  /// Rule buttons: one symbol per value of the hub's button icon vocabulary. The viewer's spec compares these keys
  /// with the TypeScript enum, so a value added there and not here fails the test run.
  public static let ruleSymbols: [String: String] = [
    "acknowledge": "checkmark.circle",
    "dismiss": "xmark",
    "silence": "bell.slash",
    "snooze": "moon.zzz",
    "view": "eye",
    "play": "play.fill",
    "open": "door.left.hand.open",
    "close": "door.left.hand.closed",
    "lock": "lock",
    "unlock": "lock.open",
    "arm": "shield",
    "arm-home": "house",
    "arm-away": "figure.walk",
    "arm-night": "moon",
    "disarm": "shield.slash",
    "light": "lightbulb",
    "alert": "exclamationmark.triangle",
    "camera": "video",
  ]

  /// The one "Mute" button over the durations, and the way back from them (`MuteGroup`).
  static let muteSymbol = "bell.slash"
  static let backSymbol = "chevron.up"

  /// Typed actions carry no icon on the wire; the phone picks the symbol from the type.
  public static func typedSymbol(for type: ActionType) -> String? {
    switch type {
    case .snooze: return muteSymbol
    case .postpone: return "clock"
    case .delete: return "trash"
    case .markAsRead: return "checkmark"
    default: return nil
    }
  }

  /// A rule button (a background call or webhook the hub's rule defined) with no icon, or one this build does not
  /// know, gets this. Any other action (open the app, navigate) and a typed action with no mapping get NO icon, as
  /// before: only a mapped icon value or a typed type adds one.
  public static let defaultSymbol = "hand.tap"

  static func isRuleButton(_ action: ActionModel) -> Bool {
    !action.typed && (action.type == .backgroundCall || action.type == .webhook || action.type == .rule)
  }

  public static func symbol(for action: ActionModel) -> String? {
    if action.typed { return typedSymbol(for: action.type) }
    if let icon = action.icon, let mapped = ruleSymbols[icon] { return mapped }
    return isRuleButton(action) ? defaultSymbol : nil
  }

  public static func notificationIcon(for action: ActionModel) -> UNNotificationActionIcon? {
    symbol(for: action).map { UNNotificationActionIcon(systemImageName: $0) }
  }
}
