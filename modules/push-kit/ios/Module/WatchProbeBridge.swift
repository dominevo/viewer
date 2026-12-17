import Foundation
import UIKit
import UserNotifications
import WatchConnectivity

/// The phone end of the watch diagnostics probe (planning#1242): hands the watch its config over WatchConnectivity,
/// receives the results it measured, and schedules the local notification the watch scene answers. A test tool.
/// The probe config is the hub base URL and the camera to watch; the phone's own token never goes to the watch. The one
/// credential that does cross is the single-use pairing grant (minutes of life) the watch redeems for its OWN token.
public final class WatchProbeBridge: NSObject, WCSessionDelegate {
  public static let shared = WatchProbeBridge()
  static let categoryId = "dominevo.watchprobe"

  /// Set by the module while JS listens.
  var onResult: (([String: Any]) -> Void)? {
    get { lock.withLock { listener } }
    set {
      let held: [[String: Any]] = lock.withLock {
        listener = newValue
        defer { heldEdits = [] }
        return newValue == nil ? [] : heldEdits
      }
      if let newValue { held.forEach(newValue) }
    }
  }

  private let lock = NSLock()
  private var listener: (([String: Any]) -> Void)?
  /// Favourites edits that arrived while no JS listened (the phone app woken in the background to receive them): kept
  /// until it does, in order, so a guaranteed transfer is never dropped on the floor. The session calls on its own
  /// queue, the module sets the listener on another: both go through the lock.
  private var heldEdits: [[String: Any]] = []

  private func deliver(_ body: [String: Any]) {
    let target: (([String: Any]) -> Void)? = lock.withLock {
      if listener == nil, body["kind"] as? String == "watch-fav-edit" { heldEdits.append(body) }
      return listener
    }
    target?(body)
  }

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

  /// Queues the pairing grant for the watch. `transferUserInfo` is delivered in order, once, even when the watch app is
  /// not running (it is woken to receive it), and unlike the application context it does not linger as a stale value
  /// holding a spent grant. A newer pairing replaces a queued older one.
  func sendPairing(_ body: [String: Any]) -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return false }
    for transfer in session.outstandingUserInfoTransfers where transfer.userInfo["kind"] as? String == "watch-pair" {
      transfer.cancel()
    }
    _ = session.transferUserInfo(body)
    return true
  }

  /// Queues the favourites list for the watch (`transferUserInfo`, guaranteed and ordered). The application context is
  /// not used: it holds one value and the probe config lives there. Only the newest list matters, so an older queued
  /// one is cancelled.
  func sendFavourites(_ body: [String: Any]) -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return false }
    for transfer in session.outstandingUserInfoTransfers where transfer.userInfo["kind"] as? String == "watch-favourites" {
      transfer.cancel()
    }
    _ = session.transferUserInfo(body)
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
      "probeHub": config["hub"] ?? "", "probeCamera": config["camera"] ?? 0,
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

  /// A queued grant that could not be delivered: the phone cancels the pairing.
  public func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
    guard error != nil, userInfoTransfer.userInfo["kind"] as? String == "watch-pair" else { return }
    onResult?(["kind": "watch-pair-undelivered", "pairingId": userInfoTransfer.userInfo["pairingId"] ?? ""])
  }

  public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { deliver(message) }
  public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { deliver(userInfo) }
}
