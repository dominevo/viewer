import UserNotifications
import UserNotificationsUI

/// The button row of the expanded notification. The system category holds no button at all (planning#1666), or those of the
/// LAST notification that registered one; the expanded view is therefore given the buttons of the notification being shown.
enum ActionBar {
  /// `hidingVerdicts` is true only once the review set has loaded with a box: the review panel then answers for the Correct / Wrong
  /// buttons. Called again when it does, and the buttons it hides come back only on a new notification.
  /// `drawnInside`: the buttons the notification draws itself.
  /// `choosingMute`: the mute durations are open.
  static func apply(userInfo: [AnyHashable: Any], to context: NSExtensionContext?, hidingVerdicts: Bool, drawnInside: Set<String>, choosingMute: Bool) {
    let records = ButtonRecord.decode(userInfo: userInfo)
    guard
      let actions = ActionCategoryBuilder.actionsToShow(
        for: records, hidingVerdicts: hidingVerdicts, drawnInside: drawnInside, choosingMute: choosingMute)
    else { return }
    context?.notificationActions = actions
  }
}
