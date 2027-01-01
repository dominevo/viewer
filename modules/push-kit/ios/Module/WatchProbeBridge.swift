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

  /// What the watch says reaches JavaScript through the relay: attached while JS observes the event (the module's
  /// OnStartObserving), detached when it stops. A favourites edit that arrives in between is held and flushed on attach.
  let relay = WatchEditRelay()

  private func deliver(_ body: [String: Any]) { relay.deliver(body) }

  private static let lastContactKey = "dominevo.watch.lastContactAt"

  /// Epoch milliseconds of the last message the watch app sent the phone (WCSession keeps no history). Kept across
  /// launches; nil until the watch has ever written.
  var lastContactAt: Double? {
    let stored = UserDefaults.standard.double(forKey: Self.lastContactKey)
    return stored > 0 ? stored : nil
  }

  /// Called for everything the watch sends (message, user info, application context), never for what the phone
  /// announces about itself.
  private func noteContact() {
    UserDefaults.standard.set(Date().timeIntervalSince1970 * 1000, forKey: Self.lastContactKey)
  }

  public struct State {
    public let supported: Bool
    public let paired: Bool
    public let installed: Bool
    public let reachable: Bool
    /// The WatchConnectivity session finished activating: nothing can be queued for the watch before that.
    public let activated: Bool

    public let lastContactAt: Double?

    init(supported: Bool, paired: Bool, installed: Bool, reachable: Bool, activated: Bool, lastContactAt: Double? = nil) {
      self.supported = supported
      self.paired = paired
      self.installed = installed
      self.reachable = reachable
      self.activated = activated
      self.lastContactAt = lastContactAt
    }

    var body: [String: Any] {
      var body: [String: Any] = [
        "supported": supported, "paired": paired, "installed": installed, "reachable": reachable,
        "activated": activated,
      ]
      if let lastContactAt { body["lastContactAt"] = lastContactAt }
      return body
    }
  }

  func activate() -> State {
    guard WCSession.isSupported() else {
      // An iPad: no Watch can be paired with it.
      muteFact?.record(paired: false, installed: false, report: [:])
      return State(supported: false, paired: false, installed: false, reachable: false, activated: false)
    }
    let session = WCSession.default
    if session.delegate == nil {
      session.delegate = self
      session.activate()
    }
    // What the watch last said about its pairing is the latest application context, which JS only hears when it
    // arrives: a JS that subscribes later (or re-activates) is told again.
    if session.activationState == .activated { deliverPairingState(session) }
    // Before activation completes `isWatchAppInstalled` reads false (or stale): paired, installed and reachable are
    // reported only from an activated session, and the `watch-state` event sent when activation completes corrects JS.
    let activated = session.activationState == .activated
    recordMuteFact(session)
    return State(
      supported: true, paired: activated && session.isPaired, installed: activated && session.isWatchAppInstalled,
      reachable: activated && session.isReachable, activated: activated, lastContactAt: lastContactAt)
  }

  private var muteFact: WatchMuteFact? { (try? PushKitConfig.load()).flatMap(WatchMuteFact.init(config:)) }

  /// The service extension groups the mute durations by this (`WatchMuteFact`).
  private func recordMuteFact(_ session: WCSession) {
    guard session.activationState == .activated else { return }
    muteFact?.record(
      paired: session.isPaired, installed: session.isWatchAppInstalled, report: session.receivedApplicationContext)
  }

  private func deliverPairingState(_ session: WCSession) {
    let context = session.receivedApplicationContext
    if context["kind"] as? String == "watch-pair-state" { deliver(context) }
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

  /// Asks the watch to send its walkie registration again (the relay dropped its call token). Queued like a pairing.
  func requestWalkieRegistration() -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return false }
    _ = session.transferUserInfo(["kind": "walkie-resend"])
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

  /// Queues "forget this hub" for the watch. Unlike the latest-wins sends, every request is kept: two removed hubs are
  /// two separate transfers, and cancelling the first would leave that hub paired on the watch.
  func sendUnpair(_ body: [String: Any]) -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return false }
    _ = session.transferUserInfo(body)
    return true
  }

  /// Queues the favourites list for the watch (`transferUserInfo`, guaranteed and ordered). The application context is
  /// not used: it holds one value and the probe config lives there. Only the newest list matters, so an older queued
  /// one is cancelled.
  func sendFavourites(_ body: [String: Any]) -> Bool { queueLatest(body, kind: "watch-favourites") }

  /// Queues the calendars the lock-screen widgets and the watch complications read (planning#1408), the same way: only
  /// the newest choice matters. The stored choice is what is offered, and only a watch body that differs from the last
  /// one this process queued is sent (`WatchCalendarQueue`): the lines and the phone's calendars never reach the watch,
  /// so writing them queues nothing. A choice that could not be queued (no watch yet) is offered again at the next
  /// write and whenever the link changes (`announceState`), so a watch paired later is told.
  @discardableResult
  func sendCalendarSelection() -> WatchCalendarQueue.Outcome {
    guard let selection = LockCalendarStore.appGroup()?.load() else { return .failed }
    calendarQueueLock.lock()
    defer { calendarQueueLock.unlock() }
    return calendarQueue.offer(selection) { queueLatest($0, kind: LockCalendarSelection.watchKind) }
  }

  private var calendarQueue = WatchCalendarQueue()
  /// The app's call and the session's delegate reach `calendarQueue` on different queues.
  private let calendarQueueLock = NSLock()

  /// Queues the designs a watch face can draw (planning#1410), from the list the app wrote for the iPhone widget. Called
  /// whenever that list is written or cleared; an empty list is sent too, so the watch forgets what it drew.
  @discardableResult
  func sendWatchDesigns(hurry: Bool = true) -> WatchDesignSendState {
    let designs = WatchDesignSync.forWatch(WidgetDesignStore.appGroup()?.load() ?? WidgetDesignList(designs: []))
    _ = activate()
    let now = (Date().timeIntervalSince1970 * 1000).rounded()
    guard let body = WatchDesignSync.body(designs, sentAt: now) else {
      return note(.failed, designs: designs, at: now, ["why": "not-encodable"])
    }
    guard WCSession.isSupported() else { return note(.noWatch, designs: designs, at: now, ["why": "unsupported"]) }
    let session = WCSession.default
    let link = WatchLink(
      activated: session.activationState == .activated, paired: session.isPaired, installed: session.isWatchAppInstalled,
      reachable: session.isReachable, priorityLeft: hurry && session.isComplicationEnabled ? session.remainingComplicationUserInfoTransfers : 0)
    switch WatchDesignPlan.make(link) {
    case .blocked(let why):
      return note(why, designs: designs, at: now, ["why": why.rawValue])
    case .send(let route):
      cancelQueued(WatchDesignSync.watchKind)
      // Noted before the hand-over: a transfer can finish, on another queue, before this function returns.
      let state = note(.waiting, designs: designs, at: now, ["route": route.rawValue, "priorityLeft": link.priorityLeft])
      switch route {
      case .direct:
        session.sendMessage(body, replyHandler: nil) { [log] error in
          // The queued copy still arrives.
          log.warning("watch designs: direct message failed", ["code": (error as NSError).code])
        }
        _ = session.transferUserInfo(body)
      case .priority: _ = session.transferCurrentComplicationUserInfo(body)
      case .queued: _ = session.transferUserInfo(body)
      }
      lastSentDesigns = designs
      return state
    }
  }

  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "watch-designs", source: "app")
  private static let designSendKey = "dominevo.watch.designSend"

  /// What became of the last list sent to the watch; nil when none ever was.
  var designSendState: WatchDesignSendState? {
    UserDefaults.standard.data(forKey: Self.designSendKey).flatMap { try? JSONDecoder().decode(WatchDesignSendState.self, from: $0) }
  }

  private func keep(_ state: WatchDesignSendState) {
    UserDefaults.standard.set(try? JSONEncoder().encode(state), forKey: Self.designSendKey)
    deliver(state.body)
  }

  private func note(_ status: WatchDesignSendState.Status, designs: [WidgetDesign], at now: Double, _ facts: [String: Any]) -> WatchDesignSendState {
    let state = WatchDesignSendState(status: status, sentAt: now, count: designs.count)
    log.info(status == .waiting ? "watch designs: sent" : "watch designs: not sent", facts.merging(["designs": designs.count]) { first, _ in first })
    keep(state)
    return state
  }

  private func designTransferFinished(_ body: [String: Any], error: Error?) {
    guard let state = designSendState else { return }
    let next = state.finished(sentAt: WatchDesignSync.sentAt(body), failed: error != nil)
    guard next != state else { return }
    log.info("watch designs: transfer finished", ["status": next.status.rawValue, "designs": next.count, "code": error.map { ($0 as NSError).code } ?? 0])
    keep(next)
  }

  /// Re-sent on a link change only when the list differs from the last one queued by this process (the first call always sends).
  private func sendWatchDesignsIfChanged() {
    let designs = WatchDesignSync.forWatch(WidgetDesignStore.appGroup()?.load() ?? WidgetDesignList(designs: []))
    guard WatchDesignSync.changed(designs, since: lastSentDesigns) else { return }
    // The first send of a launch repeats a list the system may already have taken: it does not spend a priority transfer.
    let repeated = lastSentDesigns == nil && [.waiting, .delivered].contains(designSendState?.status)
    sendWatchDesigns(hurry: !repeated)
  }

  private var lastSentDesigns: [WidgetDesign]?

  private func queueLatest(_ body: [String: Any], kind: String) -> Bool {
    _ = activate()
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return false }
    cancelQueued(kind)
    _ = session.transferUserInfo(body)
    return true
  }

  /// Only the newest of a kind is kept in the queue.
  private func cancelQueued(_ kind: String) {
    for transfer in WCSession.default.outstandingUserInfoTransfers where transfer.userInfo["kind"] as? String == kind {
      transfer.cancel()
    }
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

  /// The watch became usable (activated, paired, app installed, reachable): JS sends the favourites then, not only at
  /// start, so a watch paired later receives the list.
  private func announceState(_ session: WCSession) {
    recordMuteFact(session)
    var body: [String: Any] = [
      "kind": "watch-state", "paired": session.isPaired, "installed": session.isWatchAppInstalled,
      "reachable": session.isReachable, "activated": session.activationState == .activated,
    ]
    if let lastContactAt { body["lastContactAt"] = lastContactAt }
    deliver(body)
    if session.activationState == .activated, session.isPaired, session.isWatchAppInstalled {
      sendCalendarSelection()
      sendWatchDesignsIfChanged()
    }
  }

  public func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    // The pairing state first: JS decides to pair when the link is ready, and must already know where the watch stands.
    if state == .activated { deliverPairingState(session) }
    announceState(session)
  }

  /// The watch's pairing state (a flag and a hub address): the latest value wins.
  public func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    noteContact()
    recordMuteFact(session)
    deliver(applicationContext)
  }
  public func sessionDidBecomeInactive(_ session: WCSession) {}
  public func sessionDidDeactivate(_ session: WCSession) { session.activate() }
  public func sessionWatchStateDidChange(_ session: WCSession) { announceState(session) }
  public func sessionReachabilityDidChange(_ session: WCSession) { announceState(session) }

  /// A queued grant that could not be delivered: the phone cancels the pairing. A design list says whether it arrived.
  public func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
    if userInfoTransfer.userInfo["kind"] as? String == WatchDesignSync.watchKind {
      return designTransferFinished(userInfoTransfer.userInfo, error: error)
    }
    // A calendar choice the watch never got is offered again at the next write or change of the link.
    if error != nil, userInfoTransfer.userInfo["kind"] as? String == LockCalendarSelection.watchKind {
      calendarQueueLock.lock()
      defer { calendarQueueLock.unlock() }
      return calendarQueue.undelivered(userInfoTransfer.userInfo)
    }
    guard error != nil, userInfoTransfer.userInfo["kind"] as? String == "watch-pair" else { return }
    deliver(["kind": "watch-pair-undelivered", "pairingId": userInfoTransfer.userInfo["pairingId"] ?? ""])
  }

  public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    noteContact()
    deliver(message)
  }
  public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    noteContact()
    deliver(userInfo)
  }
}
