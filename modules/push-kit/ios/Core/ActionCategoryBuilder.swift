import Foundation
import UserNotifications

/// One notification button, as the delegate will find it again.
public struct ButtonDescriptor: Equatable {
  public let identifier: String
  public let action: ActionModel
}

public struct DroppedAction: Equatable {
  public let type: ActionType
  public let reason: String
}

public struct BuiltCategory {
  /// nil when no action became a button.
  public let category: UNNotificationCategory?
  public let buttons: [ButtonDescriptor]
  /// Actions the payload carried that did not become a button, with the
  /// reason; the caller logs them.
  public let dropped: [DroppedAction]
}

public enum ActionCategoryBuilder {
  public static let identifierPrefix = "pk."

  /// iOS shows at most four buttons.
  public static let maxButtons = 4

  public static func build(categoryId: String, actions: [ActionModel], hasToken: Bool) -> BuiltCategory {
    var buttons: [ButtonDescriptor] = []
    var notificationActions: [UNNotificationAction] = []
    var dropped: [DroppedAction] = []
    for action in actions {
      let resolved = action.resolve(hasToken: hasToken)
      if case .unavailable(let reason) = resolved {
        dropped.append(DroppedAction(type: action.type, reason: reason.rawValue))
        continue
      }
      guard let title = action.title else {
        dropped.append(DroppedAction(type: action.type, reason: "missing-title"))
        continue
      }
      if notificationActions.count >= maxButtons {
        dropped.append(DroppedAction(type: action.type, reason: "too-many"))
        continue
      }
      let identifier = "\(identifierPrefix)\(notificationActions.count)"
      var options: UNNotificationActionOptions = []
      if action.authenticationRequired { options.insert(.authenticationRequired) }
      if action.destructive { options.insert(.destructive) }
      switch resolved {
      case .open, .navigate: options.insert(.foreground)
      default: break
      }
      notificationActions.append(UNNotificationAction(identifier: identifier, title: title, options: options))
      buttons.append(ButtonDescriptor(identifier: identifier, action: action))
    }
    guard !notificationActions.isEmpty else { return BuiltCategory(category: nil, buttons: [], dropped: dropped) }
    let category = UNNotificationCategory(
      identifier: categoryId, actions: notificationActions, intentIdentifiers: [], options: [])
    return BuiltCategory(category: category, buttons: buttons, dropped: dropped)
  }

  /// The shape the delegate reads back from `userInfo`.
  public static func userInfoValue(for buttons: [ButtonDescriptor]) -> [[String: Any]] {
    buttons.map { button in
      var entry: [String: Any] = [
        "id": button.identifier, "type": button.action.type.rawValue,
        "authenticationRequired": button.action.authenticationRequired,
      ]
      if let value = button.action.value { entry["value"] = value }
      return entry
    }
  }
}

public enum CategoryMerge {
  /// Existing categories stay; the one with the same identifier is replaced.
  /// `setNotificationCategories` REPLACES the whole set, so calling it with
  /// only the new category (as Zentik does) removes every other category the
  /// app registered.
  public static func merge(existing: Set<UNNotificationCategory>, adding category: UNNotificationCategory)
    -> Set<UNNotificationCategory>
  {
    var result = existing.filter { $0.identifier != category.identifier }
    result.insert(category)
    return result
  }
}
