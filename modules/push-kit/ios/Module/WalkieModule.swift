import ExpoModulesCore
import Foundation

/// The JS side of the household walkie (planning#1305): the Push to Talk token for `registerPush`, talk start/stop, the
/// do-not-disturb switch and the target list. No UI. Inert on a build without the Push to Talk background mode.
public final class WalkieModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PushKitWalkie")

    Events("onWalkieToken", "onWalkieJoined", "onWalkiePhase", "onWalkieEnded")

    OnCreate {
      if #available(iOS 16.0, *) {
        WalkieChannel.shared.emit = { [weak self] event, body in self?.sendEvent(event, body) }
      }
    }

    OnDestroy {
      if #available(iOS 16.0, *) { WalkieChannel.shared.emit = nil }
    }

    AsyncFunction("isWalkieEnabled") { () -> Bool in
      if #available(iOS 16.0, *) { return WalkieChannel.isEnabled }
      return false
    }.runOnQueue(.main)

    // The channel's ephemeral token (hex), or nil before the system issued one.
    AsyncFunction("pushToTalkToken") { () -> String? in
      if #available(iOS 16.0, *) { return WalkieChannel.shared.pushToTalkToken }
      return nil
    }.runOnQueue(.main)

    AsyncFunction("walkieTargets") { () async -> [[String: Any]]? in
      guard #available(iOS 16.0, *), let entries = await WalkieChannel.shared.targets() else { return nil }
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
      // No `.runOnQueue` on any async closure here: a concurrent function has none (the build fails). The channel
      // methods are `@MainActor`, so the `await` hops to the main actor.
    }

    // `kind` is `device` (id: the device number as text) or `group` (id: the group id). Resolves once the system
    // accepted the request; the audio follows.
    AsyncFunction("startTalk") { (kind: String, id: String) async -> Bool in
      guard #available(iOS 16.0, *) else { return false }
      switch kind {
      case "device":
        guard let deviceId = Int(id) else { return false }
        await WalkieChannel.shared.startTalk(target: .device(deviceId))
      case "group": await WalkieChannel.shared.startTalk(target: .group(id))
      default: return false
      }
      return true
    }

    AsyncFunction("rejoinChannel") { () async in
      if #available(iOS 16.0, *) { await WalkieChannel.shared.rejoin() }
    }

    AsyncFunction("replyTalk") { () async in
      if #available(iOS 16.0, *) { await WalkieChannel.shared.replyTalk() }
    }

    // The app's own personal device on the hub: every hub call of the channel is made as it.
    AsyncFunction("configureWalkie") { (deviceId: Int, installationId: String) in
      WalkieChannel.configure(deviceId: deviceId, installationId: installationId)
    }

    AsyncFunction("stopTalk") { () async in
      if #available(iOS 16.0, *) { await WalkieChannel.shared.stopTalk() }
    }

    AsyncFunction("setDoNotDisturb") { (enabled: Bool) async in
      if #available(iOS 16.0, *) { await WalkieChannel.shared.setDoNotDisturb(enabled) }
    }

    AsyncFunction("isDoNotDisturb") { () -> Bool in
      if #available(iOS 16.0, *) { return WalkieChannel.shared.isDoNotDisturb }
      return false
    }.runOnQueue(.main)
  }
}

/// Joins the walkie channel at launch: a `pushtotalk` push that wakes a terminated app is delivered before any JS.
public class WalkieAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    if #available(iOS 16.0, *) { WalkieChannel.shared.start() }
    return false
  }
}
