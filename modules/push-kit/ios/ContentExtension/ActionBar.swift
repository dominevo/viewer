import UserNotifications
import UserNotificationsUI

/// The button row of the expanded notification. The system category holds only
/// the buttons of the LAST notification that registered one; the expanded view
/// is therefore given the buttons of the notification actually being shown.
enum ActionBar {
  static func apply(userInfo: [AnyHashable: Any], to context: NSExtensionContext?) {
    let actions = ActionCategoryBuilder.notificationActions(for: ButtonRecord.decode(userInfo: userInfo))
    // Nothing stored (a notification this kit did not decorate): leave the category's own buttons.
    guard !actions.isEmpty else { return }
    context?.notificationActions = actions
  }
}
