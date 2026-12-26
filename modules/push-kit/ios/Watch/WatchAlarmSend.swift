import Accessibility
import Foundation
import os

/// How the watch sends an alarm button (planning#1550): its own credential, over whatever network it has (the phone's, or its
/// own when the phone is away), to the hub the notification names and to no other.
enum WatchAlarmSend {
  private static let log = Logger(subsystem: "watch", category: "notification-alarm")

  /// The paired hub a notification's one-use codes belong to.
  static func hub(of userInfo: [AnyHashable: Any]) -> String? {
    WatchHub.shared.hubId(namedBy: NotificationHub.address(in: userInfo), slot: userInfo[PushKitUserInfo.slot] as? String)
  }

  static func sender(userInfo: [AnyHashable: Any]) -> WatchAlarm.Send {
    let delivery = ActionExecutor.notificationId(userInfo)
    return WatchRuleAction.sender(hub: hub(of: userInfo)) { code, hub in
      let outcome = await WatchFinishingTime.hold(
        ask: { ProcessInfo.processInfo.performExpiringActivity(withReason: "notification-alarm", using: $0) },
        work: { await post(code: code, delivery: delivery, hub: hub) })
      log.notice("alarm button finished ok=\(outcome == .completed, privacy: .public)")
      return outcome
    }
  }

  /// Over whatever VoiceOver is saying: a press moves nothing its focus is on.
  static func announce(_ text: String) {
    var words = AttributedString(text)
    words.accessibilitySpeechAnnouncementPriority = .high
    AccessibilityNotification.Announcement(words).post()
  }

  private static func post(code: String, delivery: String?, hub: String) async -> ActionOutcome {
    let result = await WatchHub.shared.authorized(hub: .hub(hub), plane: WatchRuleAction.plane, once: true) { base, token in
      ActionExecutor.ruleRequest(code: code, notificationId: delivery, credentials: ApiCredentials(endpoint: base, token: token))
    }
    var failure: WatchNetFailure?
    if case .unreachable(let met) = result { failure = met }
    return WatchRuleAction.outcome(result.reply, failure: failure)
  }
}
