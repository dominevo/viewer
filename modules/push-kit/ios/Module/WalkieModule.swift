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
        case .device(let id): return ["kind": "device", "id": id, "name": entry.name]
        case .group(let id): return ["kind": "group", "id": id, "name": entry.name]
        }
      }
    }.runOnQueue(.main)

    // `kind` is `device` or `group`. Resolves once the system accepted the request; the audio follows.
    AsyncFunction("startTalk") { (kind: String, id: Int) -> Bool in
      guard #available(iOS 16.0, *) else { return false }
      switch kind {
      case "device": WalkieChannel.shared.startTalk(target: .device(id))
      case "group": WalkieChannel.shared.startTalk(target: .group(id))
      default: return false
      }
      return true
    }.runOnQueue(.main)

    AsyncFunction("stopTalk") { () in
      if #available(iOS 16.0, *) { WalkieChannel.shared.stopTalk() }
    }.runOnQueue(.main)

    AsyncFunction("setDoNotDisturb") { (enabled: Bool) in
      if #available(iOS 16.0, *) { WalkieChannel.shared.setDoNotDisturb(enabled) }
    }.runOnQueue(.main)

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
