import CallKit
import DominevoLiveCall
import Foundation

/// The answer and mute actions, as `DoorbellDispatch` takes them.
extension CallKit.CXAction: DominevoLiveCall.SystemAction {}

/// The part of the ring that has its sound natively (the hub's live protocol): what JavaScript may ask about it, and
/// what its owner tells the system. With the other protocol nothing here does anything.
extension RingCallCenter {
  /// The setting the next ring reads. A call that is on keeps what it had.
  @discardableResult
  func setLiveProtocol(_ word: String) -> Bool { LiveProtocolChoice().set(word) }

  /// Which hub the app shows, and whether somebody is signed in to it. What was said of another one is taken back.
  func setHubOnScreen(isSignedIn: Bool, hubKey: String?) {
    guard RingHubOnScreen().set(isSignedIn: isSignedIn, hubKey: hubKey) else { return }
    SystemRingNoticeCenter().removeAll(prefix: RingFailureNotice.identifierPrefix)
  }

  func callState(callId: String) -> [String: Any]? { live.state(callId: callId) }

  /// `automatic` (a headset, else the speaker) or `speaker`.
  func setCallRoute(callId: String, route: String) {
    guard let route = CallRoute(rawValue: route) else { return }
    live.calls.setRoute(RingPayload.callUUID(for: callId), route)
  }

  /// A pass the app's signed-in JavaScript got over its own connection to `address`, while the call says `needsPass`.
  /// `livesMs`: how long it is good for. `nil`: taken, else the reason it is refused.
  func handCallPass(callId: String, address: String, token: String, deviceId: Int, livesMs: Int) -> String? {
    let refusal = token.isEmpty
      ? "token"
      : live.calls.handPass(callId: callId, address: address, token: Secret(token), camera: deviceId, livesMs: livesMs)
    if let refusal { log.warning("ring: a handed pass was refused", ["deviceId": deviceId, "reason": refusal]) }
    return refusal
  }

  /// The owner of the call's sound ended it.
  func endedByCall(_ uuid: UUID, _ reason: CXCallEndedReason) {
    guard let ring = rings[uuid] else { return }
    answeredStore?.clear(callId: ring.callId)
    end(uuid, reason: reason)
  }

  /// The system's mute button follows the call.
  func showMuted(_ uuid: UUID, muted: Bool) {
    guard rings[uuid] != nil else { return }
    let action = CXSetMutedCallAction(call: uuid, muted: muted)
    live.dispatch.asks(action.uuid)
    requestMute(action)
  }
}
