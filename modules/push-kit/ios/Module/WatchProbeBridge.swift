import Foundation
import UIKit
import UserNotifications
import WatchConnectivity

/// The phone end of the watch diagnostics probe (planning#1242): hands the watch its config over WatchConnectivity,
/// receives the results it measured, and schedules the local notification the watch scene answers. A test tool.
/// The config is the hub base URL and one short-lived signed live path; no token or credential ever goes to the watch.
public final class WatchProbeBridge: NSObject, WCSessionDelegate {
  public static let shared = WatchProbeBridge()
  static let categoryId = "dominevo.watchprobe"

  /// Set by the module while JS listens.
  var onResult: (([String: Any]) -> Void)?

  public struct State {
    public let supported: Bool
    public let paired: Bool
    public let installed: Bool
    public let reachable: Bool

    var body: [String: Bool] {
      ["supported": supported, "paired": paired, "installed": installed, "reachable": reachable]
    }
  }

  func activate() -> State {
    guard WCSession.isSupported() else { return State(supported: false, paired: false, installed: false, reachable: false) }
    let session = WCSession.default
    if session.delegate == nil {
      session.delegate = self
      session.activate()
    }
    return State(
      supported: true, paired: session.isPaired, installed: session.isWatchAppInstalled, reachable: session.isReachable)
  }

  func sendConfig(_ config: [String: Any]) -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated else { return false }
    do {
      try session.updateApplicationContext(config)
    } catch {
      return false
    }
    if session.isReachable { session.sendMessage(config, replyHandler: nil, errorHandler: nil) }
    return true
  }

  /// A local notification with an image attachment and the probe category. It carries the config too, so the watch
  /// scene polls with a link as fresh as the notification. The user locks the phone so it mirrors to the watch.
  func scheduleNotification(config: [String: Any], title: String, body: String, delaySeconds: Double) async -> Bool {
    let center = UNUserNotificationCenter.current()
    guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return false }
    // `setNotificationCategories` replaces the whole set: keep what is registered.
    var categories = await center.notificationCategories()
    if !categories.contains(where: { $0.identifier == Self.categoryId }) {
      categories.insert(UNNotificationCategory(identifier: Self.categoryId, actions: [], intentIdentifiers: []))
      center.setNotificationCategories(categories)
    }
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.categoryIdentifier = Self.categoryId
    content.userInfo = [
      "probeHub": config["hub"] ?? "", "probePath": config["path"] ?? "", "probeExp": config["exp"] ?? 0,
    ]
    if let attachment = try? Self.makeImageAttachment() { content.attachments = [attachment] }
    let request = UNNotificationRequest(
      identifier: "watchprobe-\(UUID().uuidString)", content: content,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: max(1, delaySeconds), repeats: false))
    return (try? await center.add(request)) != nil
  }

  /// An invented picture (a gradient square), drawn here so no asset ships for it.
  private static func makeImageAttachment() throws -> UNNotificationAttachment {
    let size = CGSize(width: 240, height: 240)
    let image = UIGraphicsImageRenderer(size: size).image { context in
      UIColor.systemTeal.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      UIColor.systemIndigo.setFill()
      context.fill(CGRect(x: 60, y: 60, width: 120, height: 120))
    }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("watchprobe-\(UUID().uuidString).png")
    try image.pngData()?.write(to: url)
    return try UNNotificationAttachment(identifier: "probe-image", url: url, options: nil)
  }

  // MARK: WCSessionDelegate

  public func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
  public func sessionDidBecomeInactive(_ session: WCSession) {}
  public func sessionDidDeactivate(_ session: WCSession) { session.activate() }

  public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { onResult?(message) }
  public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { onResult?(userInfo) }
}
