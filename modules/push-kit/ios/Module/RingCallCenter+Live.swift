import CallKit
import DominevoLiveCall
import Foundation

/// The part of the ring that has its sound natively (the hub's live protocol): what JavaScript may ask about it, and
/// what its owner tells the system. With the other protocol nothing here does anything.
extension RingCallCenter {
  /// The setting the next ring reads. A call that is on keeps what it had.
  @discardableResult
  func setLiveProtocol(_ word: String) -> Bool { LiveProtocolChoice().set(word) }

  func callState(callId: String) -> [String: Any]? { live.state(callId: callId) }

  /// `automatic` (a headset, else the speaker) or `speaker`.
  func setCallRoute(callId: String, route: String) {
    guard let route = CallRoute(rawValue: route) else { return }
    live.calls.setRoute(RingPayload.callUUID(for: callId), route)
  }

  /// A pass the app's signed-in JavaScript got, when this phone could not ask over https. `address` is one it has
  /// verified.
  func handCallPass(callId: String, address: String, token: String, deviceId: Int) {
    guard let url = URL(string: address), !token.isEmpty else {
      log.warning("ring: a handed pass without a usable address", ["deviceId": deviceId])
      return
    }
    live.calls.handPass(callId: callId, pass: CallPass(address: url, camera: deviceId, token: Secret(token)))
  }

  /// The owner of the call's sound ended it.
  func endedByCall(_ uuid: UUID, _ reason: CXCallEndedReason) {
    guard rings[uuid] != nil else { return }
    end(uuid, reason: reason)
  }

  /// The system's mute button follows the call.
  func showMuted(_ uuid: UUID, muted: Bool) {
    guard let ring = rings[uuid] else { return }
    setMuted(callId: ring.callId, muted: muted)
  }
}
