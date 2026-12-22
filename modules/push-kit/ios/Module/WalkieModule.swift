import ExpoModulesCore
import Foundation

/// The JS side of the household walkie (planning#1305): talk start/stop, hold-to-reply, the do-not-disturb switch and the
/// target list. No UI. The wake itself never reaches JS: a VoIP push is reported as a call by `RingCallCenter`.
/// Inert on a build without the walkie switch.
public final class WalkieModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PushKitWalkie")

    Events("onWalkiePhase", "onWalkieEnded")

    OnCreate {
      Task { @MainActor in WalkiePhone.shared.emit = { [weak self] event, body in self?.sendEvent(event, body) } }
    }

    OnDestroy {
      Task { @MainActor in WalkiePhone.shared.emit = nil }
    }

    // The phase name now, synchronously: the engine may have been busy before JS began to listen for events.
    Function("currentWalkiePhase") { () -> String in WalkiePhone.phaseMirror.value }

    AsyncFunction("isWalkieEnabled") { () -> Bool in WalkiePhone.isEnabled }

    AsyncFunction("walkieTargets") { () async -> [[String: Any]]? in
      guard let entries = await WalkiePhone.shared.targets() else { return nil }
      return entries.map { entry in
        switch entry.target {
        case .device(let id):
          var row: [String: Any] = ["kind": "device", "id": id, "name": entry.name, "available": entry.available]
          if let owner = entry.ownerName { row["ownerName"] = owner }
          switch entry.reason {
          case .dnd: row["reason"] = "dnd"
          case .noTransport: row["reason"] = "no-transport"
          case .other, nil: break
          }
          return row
        case .group(let id): return ["kind": "group", "id": id, "name": entry.name]
        }
      }
      // No `.runOnQueue` on any async closure here: a concurrent function has none (the build fails). The walkie
      // methods are `@MainActor`, so the `await` hops to the main actor.
    }

    // `kind` is `device` (id: the device number as text) or `group` (id: the group id). Resolves once the microphone
    // and the audio session were granted; the hub's floor answer follows through `onWalkiePhase` / `onWalkieEnded`.
    AsyncFunction("startTalk") { (kind: String, id: String) async -> Bool in
      switch kind {
      case "device":
        guard let deviceId = Int(id) else { return false }
        return await WalkiePhone.shared.startTalk(target: .device(deviceId))
      case "group": return await WalkiePhone.shared.startTalk(target: .group(id))
      default: return false
      }
    }

    AsyncFunction("replyTalk") { () async in await WalkiePhone.shared.replyTalk() }

    // The app's own personal device on the hub: every hub call of the walkie is made as it.
    AsyncFunction("configureWalkie") { (deviceId: Int, installationId: String) in
      WalkiePhone.configure(deviceId: deviceId, installationId: installationId)
    }

    AsyncFunction("stopTalk") { () async in await WalkiePhone.shared.stopTalk() }

    // The local flag, the engine's, and the hub's (which stops waking this device at all). No channel to leave or join.
    AsyncFunction("setDoNotDisturb") { (enabled: Bool) async in await WalkiePhone.shared.setDoNotDisturb(enabled) }

    AsyncFunction("isDoNotDisturb") { () -> Bool in WalkiePhone.doNotDisturb }
  }
}
