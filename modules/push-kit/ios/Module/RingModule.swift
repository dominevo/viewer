import ExpoModulesCore
import Foundation

/// The JS side of the ring (planning#972): the call-push token, the answered
/// call, and hanging up. Inert on a build without `PushKitRingEnabled`.
public final class RingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PushKitRing")

    Events("onVoipToken", "onRingAnswered", "onRingEnded", "onRingMuted", "onRingCall", "onRingTalkRefused")

    OnCreate {
      RingCallCenter.shared.emit = { [weak self] event, body in self?.sendEvent(event, body) }
    }

    OnDestroy { RingCallCenter.shared.emit = nil }

    AsyncFunction("isRingEnabled") { () -> Bool in RingCallCenter.shared.isStarted }.runOnQueue(.main)

    AsyncFunction("voipToken") { () -> String? in RingCallCenter.shared.currentVoipToken() }.runOnQueue(.main)

    // The call answered before JS was listening. Read AND removed.
    AsyncFunction("consumeAnsweredRing") { () -> [String: Any]? in
      guard let ring = RingCallCenter.shared.consumeAnsweredRing() else { return nil }
      var body: [String: Any] = ["callId": ring.callId, "deviceId": ring.deviceId]
      if let hubId = ring.hubId { body["hubId"] = hubId }
      return body
    }.runOnQueue(.main)

    AsyncFunction("endCall") { (callId: String) in RingCallCenter.shared.endCall(callId: callId) }.runOnQueue(.main)

    // Whether the doorbells and walkie of one hub may ring here; absent `hubKey`: the slot of an earlier build.
    AsyncFunction("setRingAllowed") { (hubKey: String?, allowed: Bool) in
      RingBarrier().setAllowed(allowed, hubKey: hubKey)
    }.runOnQueue(.main)

    // Which hub the app shows with somebody signed in: only its calls are said to have failed.
    AsyncFunction("setRingHubOnScreen") { (isSignedIn: Bool, hubKey: String?) in
      RingCallCenter.shared.setHubOnScreen(isSignedIn: isSignedIn, hubKey: hubKey)
    }.runOnQueue(.main)

    AsyncFunction("setMuted") { (callId: String, muted: Bool) in
      RingCallCenter.shared.setMuted(callId: callId, muted: muted)
    }.runOnQueue(.main)

    // The native sound of a call (the hub's live protocol). All optional for JavaScript to call: `setMuted` and
    // `endCall` above are a call's mute and hang-up as before.
    AsyncFunction("setLiveProtocol") { (word: String) -> Bool in RingCallCenter.shared.setLiveProtocol(word) }
      .runOnQueue(.main)

    AsyncFunction("ringCallState") { (callId: String) -> [String: Any]? in RingCallCenter.shared.callState(callId: callId) }
      .runOnQueue(.main)

    AsyncFunction("setRingRoute") { (callId: String, route: String) in
      RingCallCenter.shared.setCallRoute(callId: callId, route: route)
    }.runOnQueue(.main)

    AsyncFunction("handRingPass") { (callId: String, address: String, token: String, deviceId: Int, livesMs: Int) -> String? in
      RingCallCenter.shared.handCallPass(callId: callId, address: address, token: token, deviceId: deviceId, livesMs: livesMs)
    }.runOnQueue(.main)

    // Debug builds only: the same path a call push takes, without a push.
    AsyncFunction("simulateRing") { (ring: [String: Any], promise: Promise) in
      #if DEBUG
        RingCallCenter.shared.handle(userInfo: ["ring": ring]) { promise.resolve(true) }
      #else
        promise.resolve(false)
      #endif
    }.runOnQueue(.main)
  }
}
