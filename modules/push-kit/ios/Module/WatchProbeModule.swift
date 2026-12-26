import ExpoModulesCore
import Foundation

/// JS bridge of the watch diagnostics probe (planning#1242). See `WatchProbeBridge`.
public final class WatchProbeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchProbe")

    Events("onWatchProbeResult")

    // Forward only while JS observes: `sendEvent` with no listener drops the body, and a favourites edit must not be
    // lost, so the relay holds it until this starts.
    OnStartObserving {
      WatchProbeBridge.shared.relay.attach { [weak self] body in self?.sendEvent("onWatchProbeResult", body) }
    }

    OnStopObserving { WatchProbeBridge.shared.relay.detach() }

    OnDestroy { WatchProbeBridge.shared.relay.detach() }

    AsyncFunction("activate") { () -> [String: Any] in WatchProbeBridge.shared.activate().body }.runOnQueue(.main)

    AsyncFunction("sendConfig") { (config: [String: Any]) -> Bool in WatchProbeBridge.shared.sendConfig(config) }
      .runOnQueue(.main)

    AsyncFunction("sendPairing") { (body: [String: Any]) -> Bool in WatchProbeBridge.shared.sendPairing(body) }
      .runOnQueue(.main)

    AsyncFunction("sendUnpair") { (body: [String: Any]) -> Bool in WatchProbeBridge.shared.sendUnpair(body) }
      .runOnQueue(.main)

    AsyncFunction("requestWalkieRegistration") { () -> Bool in WatchProbeBridge.shared.requestWalkieRegistration() }
      .runOnQueue(.main)

    AsyncFunction("sendFavourites") { (body: [String: Any]) -> Bool in WatchProbeBridge.shared.sendFavourites(body) }
      .runOnQueue(.main)

    // The designs the watch face draws (planning#1617): send them again, and what became of the last send.
    AsyncFunction("sendWatchDesigns") { () -> [String: Any] in WatchProbeBridge.shared.sendWatchDesigns().body }
      .runOnQueue(.main)

    AsyncFunction("watchDesignsState") { () -> [String: Any]? in WatchProbeBridge.shared.designSendState?.body }
      .runOnQueue(.main)

    AsyncFunction("scheduleTestNotification") {
      (config: [String: Any], title: String, body: String, delaySeconds: Double, promise: Promise) in
      Task {
        let scheduled = await WatchProbeBridge.shared.scheduleNotification(
          config: config, title: title, body: body, delaySeconds: delaySeconds)
        promise.resolve(scheduled)
      }
    }
  }
}
