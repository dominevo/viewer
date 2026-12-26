import Foundation
import os

/// How the watch sends an alarm button (planning#1550): its own credential, over whatever network it has (the phone's, or its
/// own when the phone is away), to the hub the notification names and to no other.
enum WatchAlarmSend {
  private static let log = Logger(subsystem: "watch", category: "notification-alarm")

  /// The paired hub a notification's one-use codes belong to.
  static func hub(of userInfo: [AnyHashable: Any]) -> String? {
    WatchHub.shared.hubId(namedBy: userInfo[PushKitUserInfo.hub] as? String)
  }

  static func sender(userInfo: [AnyHashable: Any]) -> WatchAlarm.Send {
    let (hub, delivery) = (hub(of: userInfo), ActionExecutor.notificationId(userInfo))
    return { record in
      guard let hub, let code = record.action.ruleCode else { return .failed(ActionExecutor.noCredentialsReason) }
      let outcome = await WatchFinishingTime.hold(
        ask: { ProcessInfo.processInfo.performExpiringActivity(withReason: "notification-alarm", using: $0) },
        work: { await post(code: code, delivery: delivery, hub: hub) })
      log.notice("alarm button finished ok=\(outcome == .completed, privacy: .public)")
      return outcome
    }
  }

  private static func post(code: String, delivery: String?, hub: String) async -> ActionOutcome {
    let result = await WatchHub.shared.authorized(hub: .hub(hub), plane: WatchRuleAction.plane, once: true) { base, token in
      ActionExecutor.ruleRequest(code: code, notificationId: delivery, credentials: ApiCredentials(endpoint: base, token: token))
    }
    var sent = true
    if case .unreachable(let failure) = result { sent = failure.map { !$0.neverLeft } ?? false }
    return WatchRuleAction.outcome(result.reply, sent: sent)
  }
}
