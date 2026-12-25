import Foundation
import UserNotifications

/// One notification button as the service extension stored it in `userInfo`.
/// The content extension and the app read it back by the action identifier,
/// so a button is always resolved from the notification that was tapped, never
/// from the shared category (which holds only the last notification's buttons).
public struct ButtonRecord: Equatable {
  public let identifier: String
  public let action: ActionModel

  public init(identifier: String, action: ActionModel) {
    self.identifier = identifier
    self.action = action
  }

  public init?(raw: [String: Any]) {
    guard let identifier = raw["id"] as? String,
      let name = raw["type"] as? String, let type = ActionType(rawValue: name)
    else { return nil }
    self.init(
      identifier: identifier,
      action: ActionModel(
        type: type, value: raw["value"] as? String, title: raw["title"] as? String,
        destructive: (raw["destructive"] as? Bool) ?? false,
        authenticationRequired: (raw["authenticationRequired"] as? Bool) ?? false,
        typed: (raw["typed"] as? Bool) ?? false, minutes: (raw["minutes"] as? NSNumber)?.intValue,
        ruleCode: raw["rule"] as? String, verdict: (raw["verdict"] as? Bool) ?? false,
        alarm: AlarmMark(raw: raw["alarm"])))
  }

  public static func decode(userInfo: [AnyHashable: Any]) -> [ButtonRecord] {
    ((userInfo[PushKitUserInfo.buttons] as? [[String: Any]]) ?? []).compactMap(ButtonRecord.init(raw:))
  }

  public static func find(identifier: String, in userInfo: [AnyHashable: Any]) -> ButtonRecord? {
    decode(userInfo: userInfo).first { $0.identifier == identifier }
  }
}

extension ActionCategoryBuilder {
  /// The OS-enforced behaviour of a button. `authenticationRequired` is the
  /// category option iOS honours (the device must be unlocked before the
  /// action reaches any process). A button drawn inside the notification never passes
  /// through the category: `AlarmButtons` draws one only on an unlocked phone and checks again at the tap.
  public static func options(for action: ActionModel) -> UNNotificationActionOptions {
    var options: UNNotificationActionOptions = []
    if action.authenticationRequired { options.insert(.authenticationRequired) }
    if action.destructive { options.insert(.destructive) }
    switch action.type {
    case .openNotification, .navigate: options.insert(.foreground)
    default: break
    }
    return options
  }

  /// One button, with its menu icon when the action has one.
  public static func notificationAction(identifier: String, title: String, action: ActionModel) -> UNNotificationAction {
    if let icon = ActionIcons.notificationIcon(for: action) {
      return UNNotificationAction(identifier: identifier, title: title, options: options(for: action), icon: icon)
    }
    return UNNotificationAction(identifier: identifier, title: title, options: options(for: action))
  }

  /// What the action bar is set to, or nil to leave the category's own buttons: nothing stored means a notification this kit
  /// did not decorate. Hiding the verdicts or the alarm's buttons may leave none, and then the bar is empty, not the category's.
  public static func actionsToShow(
    for records: [ButtonRecord], hidingVerdicts: Bool, drawnInside: Set<String> = [], choosingMute: Bool = false
  ) -> [UNNotificationAction]? {
    let actions = notificationActions(
      for: records, hidingVerdicts: hidingVerdicts, drawnInside: drawnInside, choosingMute: choosingMute)
    guard !records.isEmpty, hidingVerdicts || !drawnInside.isEmpty || !actions.isEmpty else { return nil }
    return actions
  }

  /// The buttons the content extension puts on its own action bar, from the
  /// notification being shown (not from whichever category was registered last).
  /// `hidingVerdicts`: the review panel answers for them, so the Correct / Wrong buttons are not drawn twice.
  /// `drawnInside`: the alarm's buttons the notification draws itself (`AlarmButtons.inside`).
  /// `choosingMute`: the mute durations are open (`MuteGroup`).
  public static func notificationActions(
    for records: [ButtonRecord], hidingVerdicts: Bool = false, drawnInside: Set<String> = [], choosingMute: Bool = false
  ) -> [UNNotificationAction] {
    let visible = records.filter { !(hidingVerdicts && $0.action.verdict) && !drawnInside.contains($0.identifier) }
    return MuteGroup.entries(for: visible, choosing: choosingMute).compactMap { entry in
      switch entry {
      case .open: return MuteGroup.notificationAction(.open)
      case .back: return MuteGroup.notificationAction(.back)
      case .button(let record):
        guard let title = record.action.title else { return nil }
        return notificationAction(identifier: record.identifier, title: title, action: record.action)
      }
    }
  }
}
