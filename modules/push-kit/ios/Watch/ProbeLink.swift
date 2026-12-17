import Foundation
import WatchConnectivity
import os

/// The watch end of the phone link: receives the probe config, sends results back. No credential crosses it.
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

  private func adopt(_ body: [String: Any]) {
    guard let config = ProbeConfig(body) else { return }
    ProbeConfigStore.save(config)
    DispatchQueue.main.async { self.configLoaded = true }
  }

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if let context = session.receivedApplicationContext as [String: Any]?, !context.isEmpty { adopt(context) }
  }

  func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { adopt(context) }
  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) { adopt(message) }
}
