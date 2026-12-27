import Foundation
import UserNotifications

/// The mute durations of a notification behind one "Mute" button (planning#1557). It only changes which buttons are listed:
/// a duration keeps its identifier, title and action, so what it sends and how the notification ends are the plain button's.
/// The system draws its category before our view runs, so the category holds "Mute" too, or the durations would show for a
/// moment and then fold. It holds the plain durations where a Watch could not draw or send them (`groupsCategory`).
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

  /// Whether the push allows "Mute" in the system category: the Watch builds its buttons from it, and must be able to send the
  /// durations by itself (`canBeSentByWatch`) and to draw them (`WatchMuteFact`).
  public static func groupsCategory(userInfo: [AnyHashable: Any], watchDraws: Bool) -> Bool {
    watchDraws && canBeSentByWatch(userInfo: userInfo)
  }

  /// The push carries the hub's address, its capability and the delivery.
  public static func canBeSentByWatch(userInfo: [AnyHashable: Any]) -> Bool {
    PushActionAccess(userInfo: userInfo) != nil && ActionExecutor.notificationId(userInfo).map(HubRoute.isDeliveryRef) == true
  }

  /// The category's buttons: grouped as our view lists them, or plain. A duration that asks for an unlock keeps them all
  /// plain, the system is what asks for it.
  public static func categoryActions(for records: [ButtonRecord], grouped: Bool) -> [UNNotificationAction] {
    let locked = records.contains { isDuration($0.action) && $0.action.authenticationRequired }
    let entries = grouped && !locked ? entries(for: records, choosing: false) : records.map(Entry.button)
    return entries.compactMap { action(for: $0, opensApp: true) }
  }

  /// `opensApp`: in the category "Mute" is also shown where no view of ours runs (a mirrored notification), and there the
  /// tap opens the app on the notification.
  static func action(for entry: Entry, opensApp: Bool = false) -> UNNotificationAction? {
    switch entry {
    case .open: return notificationAction(.open, options: opensApp ? .foreground : [])
    case .back: return notificationAction(.back)
    case .button(let record):
      guard let title = record.action.title else { return nil }
      return ActionCategoryBuilder.notificationAction(identifier: record.identifier, title: title, action: record.action)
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

  /// The group's own button. In our view's list it needs no unlock, it only changes the list.
  private static func notificationAction(_ label: Label, options: UNNotificationActionOptions = []) -> UNNotificationAction {
    UNNotificationAction(
      identifier: label == .open ? openId : backId, title: title(label), options: options,
      icon: UNNotificationActionIcon(systemImageName: label == .open ? ActionIcons.muteSymbol : ActionIcons.backSymbol))
  }
}

/// What the expanded notification does once a button that ran has finished.
public enum NotificationTapEnd: Equatable { case close, closeAndForward }

extension ActionOutcome {
  /// The notification always closes, a mute duration included and a failure too; only an opening goes on to the app.
  public var tapEnd: NotificationTapEnd { forwardsToApp ? .closeAndForward : .close }
}
