import Foundation
import WatchConnectivity
import WidgetKit
import os

/// The watch end of the phone link: receives the probe config and the one-time pairing grant, sends results back.
/// The only credential that crosses is the grant (single use, minutes); the watch's own token is never sent anywhere.
final class ProbeLink: NSObject, WCSessionDelegate, ObservableObject {
  static let shared = ProbeLink()
  private let log = Logger(subsystem: "watchprobe", category: "link")

  @Published private(set) var configLoaded = ProbeConfigStore.load() != nil

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// Reachable: live message, otherwise a queued transfer the phone receives when it next runs.
  func send(_ result: ProbeResult) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    let body = result.wire
    if WCSession.default.isReachable {
      WCSession.default.sendMessage(body, replyHandler: nil) { [log] error in
        log.error("sendMessage failed: \(ProbeText.describe(error), privacy: .public)")
      }
    } else {
      WCSession.default.transferUserInfo(body)
    }
  }

  /// The phone learns how a pairing ended: the outcome name and the pairing id, nothing else.
  func sendPairingResult(pairingId: String, outcome: String) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    let body: [String: Any] = ["kind": "watch-pair-result", "pairingId": pairingId, "outcome": outcome]
    if WCSession.default.isReachable {
      WCSession.default.sendMessage(body, replyHandler: nil) { [log] error in
        log.error("pair result failed: \(ProbeText.describe(error), privacy: .public)")
      }
    } else {
      WCSession.default.transferUserInfo(body)
    }
  }

  /// Tells the phone whether this watch is paired and to which hub (never a token). The application context holds the
  /// latest value only, which is the point: the phone reads it whenever it next runs.
  func reportPairingState(_ book: WatchPairingBook) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    do {
      try WCSession.default.updateApplicationContext(WatchPairingReport.body(book))
    } catch {
      log.error("pairing state report failed: \(ProbeText.describe(error), privacy: .public)")
    }
  }

  /// A favourites edit for the phone. Always queued (`transferUserInfo`): guaranteed, ordered, delivered when the phone
  /// app next runs, so an edit made out of reach is not lost.
  func sendFavouriteEdit(_ body: [String: Any]) {
    guard WCSession.isSupported() else { return }
    WCSession.default.transferUserInfo(body)
  }

  /// The pairing ids already redeemed, newest last. Kept across launches: a queued transfer can be delivered again
  /// after a relaunch, and a grant is single use. Ids are not secrets, so UserDefaults is fine; the list is bounded.
  private static let handledKey = "watch.pairing.handled"
  private static let handledLimit = 16

  private func firstSighting(of pairingId: String) -> Bool {
    var handled = UserDefaults.standard.stringArray(forKey: Self.handledKey) ?? []
    guard !handled.contains(pairingId) else { return false }
    handled.append(pairingId)
    UserDefaults.standard.set(Array(handled.suffix(Self.handledLimit)), forKey: Self.handledKey)
    return true
  }

  private static let designsSentKey = "watch.designs.sentAt"

  /// The configured complications redraw, and the face editor asks again which designs it can offer: without that a new
  /// design stays out of the list until the system asks by itself.
  private func adoptDesigns(_ list: WidgetDesignList, body: [String: Any]) {
    let last = UserDefaults.standard.object(forKey: Self.designsSentKey) as? Double
    guard WatchDesignSync.isNewer(body, than: last) else {
      log.info("designs: already here, count \(list.designs.count, privacy: .public)")
      return
    }
    guard WidgetDesignStore.appGroup()?.save(list) == true else {
      log.error("designs: could not be stored, count \(list.designs.count, privacy: .public)")
      return
    }
    if let sent = WatchDesignSync.sentAt(body) { UserDefaults.standard.set(sent, forKey: Self.designsSentKey) }
    log.info("designs: stored, count \(list.designs.count, privacy: .public)")
    WidgetCenter.shared.reloadTimelines(ofKind: WatchDesignList.widgetKind)
    WidgetCenter.shared.invalidateConfigurationRecommendations()
  }

  private func adopt(_ body: [String: Any]) {
    if let grant = WatchPairingGrant(body) {
      // A grant is single use: a duplicate delivery (message and queued transfer) must not redeem twice.
      guard firstSighting(of: grant.pairingId) else { return }
      Task {
        let outcome = await WatchHub.shared.redeem(grant)
        await WatchPairingStatus.shared.load()
        sendPairingResult(pairingId: grant.pairingId, outcome: outcome)
      }
      return
    }
    if let forget = WatchUnpairRequest(body) {
      // The phone removed a hub: its record leaves the watch (the next hub, if any, becomes the active one).
      Task { await WatchHub.shared.unpair(phoneKey: forget.hubKey) }
      return
    }
    if body["kind"] as? String == "walkie-resend" {
      Task { @MainActor in WalkieWatch.shared.shareRegistration() }
      return
    }
    if let selection = LockCalendarSelection(watchBody: body) {
      // The calendars the complications read (planning#1408): stored where the provider reads them, then redrawn.
      if LockCalendarStore.appGroup()?.save(selection) == true {
        WidgetCalendarComplications.Kind.allCases.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0.widgetKind) }
      }
      return
    }
    if let list = WatchDesignSync.decode(body) {
      // The designs the design complication draws (planning#1410): stored where its provider reads them, then redrawn.
      adoptDesigns(list, body: body)
      return
    }
    if let favourites = WatchFavourites.decode(body) {
      Task { @MainActor in WatchFavouritesModel.shared.receive(favourites) }
      return
    }
    guard let config = ProbeConfig(body) else { return }
    ProbeConfigStore.save(config)
    DispatchQueue.main.async { self.configLoaded = true }
  }

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if let context = session.receivedApplicationContext as [String: Any]?, !context.isEmpty { adopt(context) }
    // Launch / activation: the phone is told where this watch stands whether or not anything changed.
    Task { reportPairingState(await WatchHub.shared.book()) }
  }

  func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { adopt(context) }
  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { adopt(message) }
  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) { adopt(userInfo) }
}
