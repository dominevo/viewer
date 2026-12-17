import ExpoModulesCore
import Foundation

/// JS bridge of the watch diagnostics probe (planning#1242). See `WatchProbeBridge`.
public final class WatchProbeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchProbe")

    Events("onWatchProbeResult")

    OnCreate {
      WatchProbeBridge.shared.onResult = { [weak self] body in self?.sendEvent("onWatchProbeResult", body) }
    }

    OnDestroy { WatchProbeBridge.shared.onResult = nil }

    AsyncFunction("activate") { () -> [String: Bool] in WatchProbeBridge.shared.activate().body }.runOnQueue(.main)

    AsyncFunction("sendConfig") { (config: [String: Any]) -> Bool in WatchProbeBridge.shared.sendConfig(config) }
      .runOnQueue(.main)

    AsyncFunction("sendPairing") { (body: [String: Any]) -> Bool in WatchProbeBridge.shared.sendPairing(body) }
      .runOnQueue(.main)

    AsyncFunction("sendFavourites") { (body: [String: Any]) -> Bool in WatchProbeBridge.shared.sendFavourites(body) }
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
