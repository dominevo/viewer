import ExpoNotifications
import Foundation
import UIKit
import UserNotifications

/// Runs a kit button in the app process when the system action was tapped
/// WITHOUT expanding the notification (the content extension never saw it),
/// and writes the pending intent for a plain tap.
///
/// Contract with expo-notifications' `NotificationCenterManager` (58.x, read in
/// `NotificationCenterManager.swift`):
/// - delegates are offered every response in registration order, on the main
///   thread, synchronously; a response that arrived before any delegate existed
///   is replayed to a delegate when it is added;
/// - the manager itself calls the system completion handler right after the
///   loop, so this delegate never calls it, and keeps the app alive for the
///   request with a background task;
/// - a delegate that returns `true` makes the manager DROP the stored response,
///   which would starve the JS emitter that registers later. This one always
///   returns `false`: it observes, it never claims the response.
final class PushKitNotificationDelegate: NotificationDelegate {
  private let config: PushKitConfig
  private let executor: ActionExecutor
  private let log: PushKitLog

  init(config: PushKitConfig) {
    self.config = config
    self.log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", source: "app")
    self.executor = ActionExecutor.live(config: config, log: log)
  }

  func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    let content = response.notification.request.content
    guard content.categoryIdentifier == config.categoryId || content.userInfo[PushKitUserInfo.buttons] != nil else {
      return false
    }
    let application = UIApplication.shared
    var task = UIBackgroundTaskIdentifier.invalid
    task = application.beginBackgroundTask(withName: "push-kit-action") {
      application.endBackgroundTask(task)
    }
    executor.respond(
      actionIdentifier: response.actionIdentifier, userInfo: content.userInfo,
      requestIdentifier: response.notification.request.identifier
    ) { [log] outcome in
      log.info("action handled in the app", ["outcome": "\(outcome)"])
      DispatchQueue.main.async { application.endBackgroundTask(task) }
    }
    return false
  }
}
