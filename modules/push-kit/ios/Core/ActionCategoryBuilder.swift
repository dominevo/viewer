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

  /// `groupsMutes`: the mute durations are one "Mute" in the category (`MuteGroup.groupsCategory`). `buttons` is every
  /// button either way, each under the identifier of its own place.
  public static func build(
    categoryId: String, actions: [ActionModel], hasToken: Bool, hasHubAccess: Bool = false, groupsMutes: Bool = false
  ) -> BuiltCategory {
    var buttons: [ButtonDescriptor] = []
    var dropped: [DroppedAction] = []
    for action in actions {
      let resolved = action.resolve(hasToken: hasToken, hasHubAccess: hasHubAccess)
      if case .unavailable(let reason) = resolved {
        dropped.append(DroppedAction(type: action.type, reason: reason.rawValue))
        continue
      }
      guard action.title != nil else {
        dropped.append(DroppedAction(type: action.type, reason: "missing-title"))
        continue
      }
      buttons.append(ButtonDescriptor(identifier: "\(identifierPrefix)\(buttons.count)", action: action))
    }
    guard !buttons.isEmpty else { return BuiltCategory(category: nil, buttons: [], dropped: dropped) }
    let records = buttons.map { ButtonRecord(identifier: $0.identifier, action: $0.action) }
    let category = UNNotificationCategory(
      identifier: categoryId, actions: MuteGroup.categoryActions(for: records, grouped: groupsMutes), intentIdentifiers: [], options: [])
    return BuiltCategory(category: category, buttons: buttons, dropped: dropped)
  }

  /// The shape the delegate reads back from `userInfo`.
  public static func userInfoValue(for buttons: [ButtonDescriptor]) -> [[String: Any]] {
    buttons.map { button in
      var entry: [String: Any] = [
        "id": button.identifier, "type": button.action.type.rawValue,
        "authenticationRequired": button.action.authenticationRequired,
        "destructive": button.action.destructive,
      ]
      if let value = button.action.value { entry["value"] = value }
      if let title = button.action.title { entry["title"] = title }
      if button.action.typed { entry["typed"] = true }
      if let minutes = button.action.minutes { entry["minutes"] = minutes }
      if let code = button.action.ruleCode { entry["rule"] = code }
      if let icon = button.action.icon { entry["icon"] = icon }
      if button.action.verdict { entry["verdict"] = true }
      if let alarm = button.action.alarm { entry["alarm"] = alarm.value }
      return entry
    }
  }
}

public enum CategoryMerge {
  /// Existing categories stay; the one with the same identifier is replaced.
  /// `setNotificationCategories` REPLACES the whole set, so calling it with
  /// only the new category (as Zentik does) removes every other category the
  /// app registered.
  /// A category with no actions never replaces one that has actions: the system holds one button set per id,
  /// and a still-visible notification would lose its buttons to a button-less push.
  public static func merge(existing: Set<UNNotificationCategory>, adding category: UNNotificationCategory)
    -> Set<UNNotificationCategory>
  {
    if category.actions.isEmpty,
      existing.contains(where: { $0.identifier == category.identifier && !$0.actions.isEmpty })
    {
      return existing
    }
    var result = existing.filter { $0.identifier != category.identifier }
    result.insert(category)
    return result
  }
}

/// Whether a notification gets the content extension's category. The extension
/// is bound to that category id, so a notification without it shows the plain
/// system expansion. Buttons alone justify it, and so does anything the
/// extension can show (an image, a LIVE or a LIVE_GRANT entry). A text-only
/// notification gets none: the extension would open an empty view.
public enum ExtensionCategory {
  public static func needed(hasButtons: Bool, hasImage: Bool, hasLive: Bool, hasGrant: Bool, hasMedia: Bool = false, hasControls: Bool = false,
    hasReview: Bool = false, hasContent: Bool = false)
    -> Bool
  {
    hasButtons || hasImage || hasLive || hasGrant || hasMedia || hasControls || hasReview || hasContent
  }

  /// What the payload promises, before any download: an attachment with a byte cap is an image.
  public static func neededByPayload(_ payload: PushPayload, hasButtons: Bool) -> Bool {
    needed(
      hasButtons: hasButtons,
      hasImage: payload.attachments.contains { AttachmentPolicy.byteCap(mediaType: $0.mediaType) != nil },
      hasLive: payload.liveURL != nil,
      hasGrant: LiveHandOver.grantUserInfoValue(for: payload) != nil,
      hasMedia: !MediaHandOver.items(for: payload).isEmpty,
      hasControls: ControlsHandOver.userInfoValue(for: payload) != nil,
      hasReview: ReviewHandOver.userInfoValue(for: payload) != nil,
      hasContent: ContentHandOver.userInfoValue(for: payload) != nil)
  }

  /// A category with no buttons; it only binds the extension.
  public static func empty(id: String) -> UNNotificationCategory {
    UNNotificationCategory(identifier: id, actions: [], intentIdentifiers: [], options: [])
  }
}

/// What `registerButtons` does with the system category set.
public enum CategoryRegistration {
  public enum Plan {
    /// Nothing for the extension to show and no buttons: leave the notification alone.
    case skip
    /// The media category (no buttons) is already registered: only set `categoryIdentifier` to this id.
    case reuseExisting(id: String)
    /// Merge this category into the registered set, then set `categoryIdentifier` to its identifier.
    case register(UNNotificationCategory)
  }

  /// The media category never carries buttons. A push without buttons gets it: sharing the dynamic one would show it under
  /// the buttons another push registered. So does a push with buttons when `buttonless` (planning#1666): the system draws the
  /// category's before our view runs, and the view sets the list from the notification's records. `buttonless` only when no
  /// Watch would lose them (`WatchMuteFact.watchSetsButtons`); else the push keeps the dynamic category (`built`).
  public static func plan(
    built: UNNotificationCategory?, neededWithoutButtons: Bool, mediaCategoryId: String,
    existingIds: Set<String>, buttonless: Bool = false
  ) -> Plan {
    if let built, !buttonless { return .register(built) }
    guard built != nil || neededWithoutButtons else { return .skip }
    return existingIds.contains(mediaCategoryId)
      ? .reuseExisting(id: mediaCategoryId) : .register(ExtensionCategory.empty(id: mediaCategoryId))
  }
}
