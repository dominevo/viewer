import Foundation
import UserNotifications

/// The mute durations of a notification behind one "Mute" button (planning#1557). It only changes which buttons are listed:
/// a duration keeps its identifier, title and action, so what it sends and how the notification ends are the plain button's.
/// "Mute" and "Back" exist only in the list that is on screen, never in the system category: with no code of ours running
/// there, a "Mute" button could not show the durations, so the category keeps them as plain buttons.
public enum MuteGroup {
  public static let openId = "pk.mute.open"
  public static let backId = "pk.mute.back"

  public enum Entry: Equatable {
    case button(ButtonRecord)
    /// "Mute": shows the durations.
    case open
    /// "Back": shows the whole list again.
    case back

    public var identifier: String {
      switch self {
      case .button(let record): return record.identifier
      case .open: return openId
      case .back: return backId
      }
    }
  }

  /// A mute the hub sent as a typed action with its minutes. A link button that mutes something else is not one.
  public static func isDuration(_ action: ActionModel) -> Bool { action.typed && action.type == .snooze && action.title != nil }

  /// Two durations or more. A single one stays the button it is: a group would only add a tap.
  public static func isGrouped(_ records: [ButtonRecord]) -> Bool { records.filter { isDuration($0.action) }.count > 1 }

  /// The list to show. Closed: one "Mute" where the first duration was, everything else in its place. Choosing: the durations
  /// and "Back". With nothing to group the list is the notification's own, whatever `choosing` says.
  public static func entries(for records: [ButtonRecord], choosing: Bool) -> [Entry] {
    guard isGrouped(records), let first = records.firstIndex(where: { isDuration($0.action) }) else { return records.map(Entry.button) }
    if choosing { return records.filter { isDuration($0.action) }.map(Entry.button) + [.back] }
    return records.enumerated().compactMap { index, record in
      guard isDuration(record.action) else { return .button(record) }
      return index == first ? .open : nil
    }
  }

  /// Whether the durations are shown after a tap on one of the group's own buttons; nil for any other button, which runs.
  public static func choosing(afterTap identifier: String) -> Bool? {
    switch identifier {
    case openId: return true
    case backId: return false
    default: return nil
    }
  }

  public enum Label: String { case open, back }

  public static func title(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("mute.\(label.rawValue)", preferredLanguages: preferredLanguages)
  }

  /// The group's own button in the notification's action list; it needs no unlock, it only changes the list.
  static func notificationAction(_ label: Label) -> UNNotificationAction {
    UNNotificationAction(
      identifier: label == .open ? openId : backId, title: title(label), options: [],
      icon: UNNotificationActionIcon(systemImageName: label == .open ? ActionIcons.muteSymbol : ActionIcons.backSymbol))
  }
}

/// What the expanded notification does once a button that ran has finished.
public enum NotificationTapEnd: Equatable { case close, closeAndForward }

extension ActionOutcome {
  /// The notification always closes, a mute duration included and a failure too; only an opening goes on to the app.
  public var tapEnd: NotificationTapEnd { forwardsToApp ? .closeAndForward : .close }
}
