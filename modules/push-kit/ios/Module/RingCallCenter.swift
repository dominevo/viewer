import AVFoundation
import CallKit
import Foundation
import PushKit
import UIKit

/// The Info.plist switch the build plugin writes when the ring is enabled.
/// Without it nothing here starts: a binary that registers for call pushes
/// must report every one of them as a call, so registering is opt-in per build.
enum RingConfig {
  static let enabledKey = "PushKitRingEnabled"
  static let callerLabelKey = "PushKitRingCallerLabel"

  static var isEnabled: Bool { (Bundle.main.object(forInfoDictionaryKey: enabledKey) as? Bool) == true }
  /// What the call screen shows when the push names no camera.
  static var callerLabel: String {
    (Bundle.main.object(forInfoDictionaryKey: callerLabelKey) as? String) ?? "Doorbell"
  }
}

/// A doorbell ring as an incoming call (planning#972): the call-push registry
/// and the system call provider, in one object that lives for the process.
///
/// The one rule everything here is shaped by: EVERY call push must be reported
/// to the system as a call before its handler returns (iOS 13 SDK and later),
/// or the system stops delivering them and can terminate the app. So a push
/// that cannot be read, that already expired or that cancels an unknown ring
/// is still reported, and then ended at once.
///
/// It starts from the app delegate subscriber, not from JS: a push that
/// launches a terminated app is delivered before any JS has run.
final class RingCallCenter: NSObject {
  static let shared = RingCallCenter()

  /// Set by the Expo module while it is alive; nil while no JS is listening.
  var emit: ((_ event: String, _ body: [String: Any]) -> Void)?

  private var registry: PKPushRegistry?
  private var provider: CXProvider?
  private let callController = CXCallController()
  private var rings: [UUID: RingPayload] = [:]
  private var answered: Set<UUID> = []
  private var timeouts: [UUID: DispatchWorkItem] = [:]
  private var voipToken: String?
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "ring", source: "app")

  private static let tokenDefaultsKey = "push-kit.ring.voipToken"

  // MARK: start

  /// Idempotent. Main thread.
  func start() {
    guard RingConfig.isEnabled, registry == nil else { return }
    let configuration = CXProviderConfiguration()
    configuration.supportsVideo = true
    configuration.maximumCallGroups = 1
    configuration.maximumCallsPerCallGroup = 1
    configuration.supportedHandleTypes = [.generic]
    // A doorbell press is not a conversation: keep it out of the Phone app's Recents.
    configuration.includesCallsInRecents = false
    let provider = CXProvider(configuration: configuration)
    provider.setDelegate(self, queue: .main)
    self.provider = provider

    let registry = PKPushRegistry(queue: .main)
    registry.delegate = self
    registry.desiredPushTypes = [.voIP]
    self.registry = registry
    log.info("ring: call push registry started")
  }

  var isStarted: Bool { registry != nil }

  /// The call-push token (hex), from this launch or the last one that reported it.
  func currentVoipToken() -> String? {
    voipToken ?? UserDefaults.standard.string(forKey: RingCallCenter.tokenDefaultsKey)
  }

  private var answeredStore: AnsweredRingStore? {
    guard let config = try? PushKitConfig.load() else { return nil }
    return AnsweredRingStore(defaults: .standard, servicePrefix: config.servicePrefix)
  }

  func consumeAnsweredRing() -> AnsweredRing? { answeredStore?.consume() }

  // MARK: the push

  /// Every path through here reports a call. `completion` runs after the report.
  func handle(userInfo: [AnyHashable: Any], completion: @escaping () -> Void) {
    guard let provider = provider else {
      // Not reachable through PushKit (the registry exists only after `start`); a debug caller only.
      completion()
      return
    }
    let parsed = RingPayload.parse(userInfo: userInfo) { sealed in try self.decryptor().decrypt(sealed) }
    switch parsed {
    case .invalid(let reason):
      log.error("ring: push could not be read; reported and ended", ["reason": reason.rawValue])
      reportAndEnd(provider, uuid: UUID(), name: RingConfig.callerLabel, reason: .failed, completion: completion)
    case .ring(let ring):
      let uuid = ring.callUUID
      switch ring.operation {
      case .cancel:
        if rings[uuid] != nil {
          log.info("ring: cancelled by the hub", ["reason": ring.reason ?? "none"])
          end(uuid, reason: ring.reason == "answered-elsewhere" ? .answeredElsewhere : .remoteEnded)
          completion()
        } else {
          // The rule above: a cancel for a ring this process never saw is still a call push.
          log.warning("ring: cancel for an unknown ring; reported and ended")
          reportAndEnd(
            provider, uuid: uuid, name: ring.displayName ?? RingConfig.callerLabel, reason: .remoteEnded,
            completion: completion)
        }
      case .ring:
        let seconds = ring.ringSeconds()
        if seconds <= 0 {
          log.warning("ring: arrived after its expiry; reported and ended")
          reportAndEnd(
            provider, uuid: uuid, name: ring.displayName ?? RingConfig.callerLabel, reason: .unanswered,
            completion: completion)
          return
        }
        rings[uuid] = ring
        provider.reportNewIncomingCall(with: uuid, update: update(name: ring.displayName)) { [weak self] error in
          guard let self = self else { return completion() }
          if let error = error {
            // Do Not Disturb, a blocked caller, or the same press delivered twice: the system
            // counted the report either way.
            self.log.warning("ring: the system refused the call", ["error": "\(error)"])
            if (error as? CXErrorCodeIncomingCallError)?.code != .callUUIDAlreadyExists { self.rings[uuid] = nil }
          } else {
            self.log.info("ring: ringing", ["deviceId": ring.deviceId, "seconds": Int(seconds)])
            self.scheduleTimeout(uuid, after: seconds)
          }
          completion()
        }
      }
    }
  }

  private func update(name: String?) -> CXCallUpdate {
    let label = name ?? RingConfig.callerLabel
    let update = CXCallUpdate()
    update.remoteHandle = CXHandle(type: .generic, value: label)
    update.localizedCallerName = label
    update.hasVideo = true
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false
    return update
  }

  private func reportAndEnd(
    _ provider: CXProvider, uuid: UUID, name: String, reason: CXCallEndedReason, completion: @escaping () -> Void
  ) {
    provider.reportNewIncomingCall(with: uuid, update: update(name: name)) { _ in
      provider.reportCall(with: uuid, endedAt: Date(), reason: reason)
      completion()
    }
  }

  private func decryptor() -> FallbackEnvelopeDecryptor {
    var pems: [String] = []
    if let config = try? PushKitConfig.load() {
      let registration = RegistrationStore(config: config)
      if let pem = try? registration.privateKeyPem() { pems.append(pem) }
      if let previous = try? registration.previousPrivateKeyPem() { pems.append(previous) }
    }
    return FallbackEnvelopeDecryptor(privateKeyPEMs: pems)
  }

  // MARK: ending

  private func scheduleTimeout(_ uuid: UUID, after seconds: TimeInterval) {
    let work = DispatchWorkItem { [weak self] in
      guard let self = self, self.rings[uuid] != nil, !self.answered.contains(uuid) else { return }
      self.log.info("ring: nobody answered")
      self.end(uuid, reason: .unanswered)
    }
    timeouts[uuid] = work
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
  }

  /// The system is told the call ended (not the user's doing).
  private func end(_ uuid: UUID, reason: CXCallEndedReason) {
    provider?.reportCall(with: uuid, endedAt: Date(), reason: reason)
    forget(uuid, cause: reason == .unanswered ? "timeout" : "remote")
  }

  private func forget(_ uuid: UUID, cause: String) {
    timeouts.removeValue(forKey: uuid)?.cancel()
    guard let ring = rings.removeValue(forKey: uuid) else { return }
    let wasAnswered = answered.remove(uuid) != nil
    emit?("onRingEnded", ["callId": ring.callId, "deviceId": ring.deviceId, "cause": cause, "answered": wasAnswered])
  }

  /// JS hung up (or the live view closed): ask the system to end the call.
  func endCall(callId: String) {
    let uuid = RingPayload.callUUID(for: callId)
    guard rings[uuid] != nil else { return }
    callController.request(CXTransaction(action: CXEndCallAction(call: uuid))) { [weak self] error in
      if let error = error { self?.log.warning("ring: end request refused", ["error": "\(error)"]) }
    }
  }
}

// MARK: - PushKit

extension RingCallCenter: PKPushRegistryDelegate {
  func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    guard type == .voIP else { return }
    let token = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    voipToken = token
    UserDefaults.standard.set(token, forKey: RingCallCenter.tokenDefaultsKey)
    log.info("ring: call push token updated")
    emit?("onVoipToken", ["token": token])
  }

  func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    guard type == .voIP else { return }
    voipToken = nil
    UserDefaults.standard.removeObject(forKey: RingCallCenter.tokenDefaultsKey)
    log.warning("ring: call push token invalidated")
    emit?("onVoipToken", [:])
  }

  func pushRegistry(
    _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    guard type == .voIP else { return completion() }
    handle(userInfo: payload.dictionaryPayload, completion: completion)
  }
}

// MARK: - CallKit

extension RingCallCenter: CXProviderDelegate {
  func providerDidReset(_ provider: CXProvider) {
    log.warning("ring: provider reset")
    for uuid in Array(rings.keys) { forget(uuid, cause: "reset") }
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    guard let ring = rings[action.callUUID] else { return action.fail() }
    timeouts.removeValue(forKey: action.callUUID)?.cancel()
    answered.insert(action.callUUID)
    // Kept for a JS side that is not up yet (a ring that launched the app); read once.
    answeredStore?.write(AnsweredRing(callId: ring.callId, deviceId: ring.deviceId, hubId: ring.hubId, at: Date()))
    log.info("ring: answered", ["deviceId": ring.deviceId])
    var body: [String: Any] = ["callId": ring.callId, "deviceId": ring.deviceId]
    if let hubId = ring.hubId { body["hubId"] = hubId }
    emit?("onRingAnswered", body)
    action.fulfill()
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    let wasAnswered = answered.contains(action.callUUID)
    if !wasAnswered { answeredStore?.clear() }
    forget(action.callUUID, cause: wasAnswered ? "hangup" : "declined")
    action.fulfill()
  }

  /// The system owns the audio session for the length of the call. The talk
  /// session (WebRTC) must start capturing only after this, and JS is told.
  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    emit?("onRingAudio", ["active": true])
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    emit?("onRingAudio", ["active": false])
  }
}
