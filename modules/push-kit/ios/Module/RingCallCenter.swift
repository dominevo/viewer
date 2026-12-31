import AVFoundation
import CallKit
import DominevoLiveCall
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
  private(set) var rings: [UUID: RingPayload] = [:]
  private var answered: Set<UUID> = []
  private var timeouts: [UUID: DispatchWorkItem] = [:]
  private var voipToken: String?
  /// Walkie calls this process is showing (planning#1305): kept apart from `rings` so a walkie never reaches JS as a
  /// doorbell (`onRingAnswered`) and a ring never opens a listen.
  private var walkieCalls: [UUID: WalkieIncoming] = [:]
  private var answeredWalkie: UUID?
  /// The unanswered timer of each ringing walkie call; cancelled on answer and on every end path.
  private var walkieTimeouts: [UUID: DispatchWorkItem] = [:]
  let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "ring", source: "app")
  /// The native sound of a call, with the hub's live protocol (`RingCallCenter+Live.swift`).
  private(set) lazy var live = RingLive(center: self)

  private static let tokenDefaultsKey = "push-kit.ring.voipToken"

  // MARK: start

  /// Idempotent. Main thread.
  func start() {
    guard RingConfig.isEnabled || WalkiePhone.isEnabled, registry == nil else { return }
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

  var answeredStore: AnsweredRingStore? {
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
    // `f` names the key the hub sealed this push for (one key per saved server); the same lookup the notification
    // extension uses, so a push opens with the slot of the hub that sent it.
    let candidates = keyCandidates(fingerprint: userInfo["f"] as? String)
    // One registry, two kinds of call push: a doorbell ring and a household walkie wake (planning#1305).
    // The slot whose key opened the push is the registration with the hub that rang.
    var openedBy: PushSlot?
    let route = CallPushRoute.route(userInfo: userInfo) { sealed in
      let opened = try PushKeyResolver.decrypt(sealed, candidates: candidates)
      openedBy = opened.slot
      return opened.data
    }
    let parsed: RingPayload.Parsed
    let mayRing = RingBarrier().mayRing(openedBy)
    switch route {
    case .walkie(let wake):
      return handleWalkie(wake, mayRing: mayRing, provider: provider, completion: completion)
    case .ring(let ring): parsed = ring
    }
    switch RingDecision.decide(parsed, liveCalls: Set(rings.keys), mayRing: mayRing) {
    case .reportThenEnd(let uuid, let name, let reason, let why):
      log.warning("ring: \(why); reported and ended")
      reportAndEnd(provider, uuid: uuid, name: name ?? RingConfig.callerLabel, reason: cxReason(reason), completion: completion)
    case .ring(let ring, let seconds):
      let uuid = ring.callUUID
      let alreadyShown = rings[uuid] != nil
      rings[uuid] = ring
      let asked = DoorbellRing(uuid: uuid, callId: ring.callId, camera: ring.deviceId, hubKey: openedBy?.id)
      live.calls.ring(asked) {
        provider.reportNewIncomingCall(with: uuid, update: update(name: ring.displayName)) { [weak self] error in
          guard let self = self else { return completion() }
          if let error = error {
            if (error as? CXErrorCodeIncomingCallError)?.code == .callUUIDAlreadyExists {
              // The hub re-sent the same press with a new expiry: one call, a restarted timer (unless it was answered).
              if alreadyShown && !self.answered.contains(uuid) { self.scheduleTimeout(uuid, after: seconds) }
            } else {
              // Do Not Disturb or a blocked caller: the system counted the report either way.
              self.log.warning("ring: the system refused the call", ["error": "\(error)"])
              self.rings[uuid] = nil
              self.live.calls.end(uuid, .unanswered)
            }
          } else {
            self.log.info("ring: ringing", ["deviceId": ring.deviceId, "seconds": Int(seconds)])
            self.scheduleTimeout(uuid, after: seconds)
          }
          completion()
        }
      }
    }
  }

  private func cxReason(_ reason: RingEndReason) -> CXCallEndedReason {
    switch reason {
    case .failed: return .failed
    case .remoteEnded: return .remoteEnded
    case .unanswered: return .unanswered
    case .answeredElsewhere: return .answeredElsewhere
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
    provider.reportNewIncomingCall(with: uuid, update: update(name: name)) { [weak self] _ in
      provider.reportCall(with: uuid, endedAt: Date(), reason: reason)
      // A ring this process was showing is over: JS and the timer are told.
      self?.forget(uuid, cause: "remote", how: reason == .answeredElsewhere ? .answeredElsewhere : nil)
      completion()
    }
  }

  // MARK: the walkie wake

  /// Every wake is reported as a call, then (when it cannot ring) ended at once: the system punishes an unreported one.
  private func handleWalkie(
    _ wake: WalkieWakeParsed, mayRing: Bool, provider: CXProvider, completion: @escaping () -> Void
  ) {
    let decision = WalkieCallDecision.decide(
      wake, doNotDisturb: WalkiePhone.doNotDisturb,
      busy: live.dispatch.isBusy(walkie: !walkieCalls.isEmpty || WalkieCallState.engineBusy), mayRing: mayRing)
    switch decision {
    case .reportThenEnd(let speaker, let why):
      log.warning("walkie: push not played, \(why); reported and ended")
      reportAndEndWalkie(provider, speaker: speaker, completion: completion)
    case .ring(let voice):
      if UIApplication.shared.applicationState == .active {
        // In the foreground there is no ring: the call is reported (the push contract), ended at once, and the voice plays.
        reportAndEndWalkie(provider, speaker: voice.speakerName) {
          completion()
          Task { @MainActor in WalkiePhone.shared.playForeground(voice) }
        }
        return
      }
      let uuid = UUID()
      walkieCalls[uuid] = voice
      provider.reportNewIncomingCall(with: uuid, update: walkieUpdate(speaker: voice.speakerName)) { [weak self] error in
        if let error = error {
          self?.log.warning("walkie: the system refused the call", ["error": "\(error)"])
          self?.clearWalkie(uuid)
        } else {
          self?.scheduleWalkieTimeout(uuid)
        }
        completion()
      }
    }
  }

  private func scheduleWalkieTimeout(_ uuid: UUID) {
    walkieTimeouts.removeValue(forKey: uuid)?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self = self,
        WalkieCallTimeout.shouldExpire(uuid, live: Set(self.walkieCalls.keys), answered: self.answeredWalkie)
      else { return }
      self.log.info("walkie: nobody answered")
      self.provider?.reportCall(with: uuid, endedAt: Date(), reason: .unanswered)
      self.clearWalkie(uuid)
    }
    walkieTimeouts[uuid] = work
    DispatchQueue.main.asyncAfter(deadline: .now() + WalkieCallTimeout.seconds, execute: work)
  }

  /// Forgets a walkie call and its timer: the centre is no longer busy with it.
  private func clearWalkie(_ uuid: UUID) {
    walkieTimeouts.removeValue(forKey: uuid)?.cancel()
    walkieCalls[uuid] = nil
    if answeredWalkie == uuid { answeredWalkie = nil }
    live.calls.walkieEnded(uuid)
  }

  private func walkieUpdate(speaker: String?) -> CXCallUpdate {
    let update = CXCallUpdate()
    let title = WalkieText.callTitle(speaker: speaker)
    update.remoteHandle = CXHandle(type: .generic, value: title)
    update.localizedCallerName = title
    update.hasVideo = false
    update.supportsHolding = false
    update.supportsGrouping = false
    update.supportsUngrouping = false
    update.supportsDTMF = false
    return update
  }

  private func reportAndEndWalkie(_ provider: CXProvider, speaker: String?, completion: @escaping () -> Void) {
    let uuid = UUID()
    provider.reportNewIncomingCall(with: uuid, update: walkieUpdate(speaker: speaker)) { _ in
      provider.reportCall(with: uuid, endedAt: Date(), reason: .failed)
      completion()
    }
  }

  /// The listen ended (the speaker let go, the hub closed it): the system call ends with it.
  func walkieListenEnded() {
    guard let uuid = answeredWalkie else { return }
    provider?.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
    clearWalkie(uuid)
  }

  private func keyCandidates(fingerprint: String?) -> [PushKeyCandidate] {
    guard let config = try? PushKitConfig.load() else { return [] }
    do { return try PushKeyResolver(config: config).candidates(fingerprint: fingerprint) } catch {
      log.error("ring: keychain read failed", ["error": "\(error)"])
      return []
    }
  }

  // MARK: ending

  private func scheduleTimeout(_ uuid: UUID, after seconds: TimeInterval) {
    timeouts.removeValue(forKey: uuid)?.cancel()
    let work = DispatchWorkItem { [weak self] in
      guard let self = self, self.rings[uuid] != nil, !self.answered.contains(uuid) else { return }
      self.log.info("ring: nobody answered")
      self.end(uuid, reason: .unanswered)
    }
    timeouts[uuid] = work
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
  }

  /// The system is told the call ended (not the user's doing).
  func end(_ uuid: UUID, reason: CXCallEndedReason) {
    provider?.reportCall(with: uuid, endedAt: Date(), reason: reason)
    forget(uuid, cause: reason == .unanswered ? "timeout" : "remote")
  }

  private func forget(_ uuid: UUID, cause: String, how: RingEnd? = nil) {
    timeouts.removeValue(forKey: uuid)?.cancel()
    live.dispatch.ended(uuid, how ?? Self.ringEnd(cause))
    guard let ring = rings.removeValue(forKey: uuid) else { return }
    let wasAnswered = answered.remove(uuid) != nil
    var body: [String: Any] = ["callId": ring.callId, "deviceId": ring.deviceId, "cause": cause, "answered": wasAnswered]
    if let hubId = ring.hubId { body["hubId"] = hubId }
    emit?("onRingEnded", body)
  }

  private static func ringEnd(_ cause: String) -> RingEnd {
    switch cause {
    case "hangup": return .hungUp
    case "declined": return .declined
    case "timeout": return .unanswered
    case "reset": return .reset
    default: return .cancelled
    }
  }

  /// JS hung up (or the live view closed): ask the system to end the call.
  func endCall(callId: String) {
    let uuid = RingPayload.callUUID(for: callId)
    guard rings[uuid] != nil else { return }
    callController.request(CXTransaction(action: CXEndCallAction(call: uuid))) { [weak self] error in
      if let error = error { self?.log.warning("ring: end request refused", ["error": "\(error)"]) }
    }
  }

  /// JS muted or unmuted the microphone: the system call UI is asked to show the same. The system answers through
  /// `CXSetMutedCallAction`, which JS receives as `onRingMuted` and ignores when it already matches.
  func setMuted(callId: String, muted: Bool) {
    let uuid = RingPayload.callUUID(for: callId)
    guard answered.contains(uuid) else { return }
    requestMute(CXSetMutedCallAction(call: uuid, muted: muted))
  }

  func requestMute(_ action: CXSetMutedCallAction) {
    callController.request(CXTransaction(action: action)) { [weak self] error in
      if let error = error { self?.log.warning("ring: mute request refused", ["error": "\(error)"]) }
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
    for uuid in Array(walkieCalls.keys) { clearWalkie(uuid) }
    answeredWalkie = nil
    live.dispatch.reset()
    Task { @MainActor in WalkiePhone.shared.abort() }
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    if walkieCalls[action.callUUID] != nil {
      answeredWalkie = action.callUUID
      live.calls.walkieAnswered(action.callUUID)
      walkieTimeouts.removeValue(forKey: action.callUUID)?.cancel()
      // The category is set before the system activates the session; the listen starts in `didActivate`.
      try? WalkiePhone.configureSessionCategory()
      action.fulfill()
      return
    }
    guard let ring = rings[action.callUUID] else { return action.fail() }
    timeouts.removeValue(forKey: action.callUUID)?.cancel()
    answered.insert(action.callUUID)
    // Kept for a JS side that is not up yet (a ring that launched the app); read once.
    answeredStore?.write(AnsweredRing(callId: ring.callId, deviceId: ring.deviceId, hubId: ring.hubId, at: Date()))
    log.info("ring: answered", ["deviceId": ring.deviceId])
    var body: [String: Any] = ["callId": ring.callId, "deviceId": ring.deviceId]
    if let hubId = ring.hubId { body["hubId"] = hubId }
    emit?("onRingAnswered", body)
    // With the sound in native hands the answer holds only once the hub knows this phone, at most for 3 s. One that
    // fails leaves nothing for JavaScript to pick up later, unless its page is to say so.
    live.dispatch.answer(action.callUUID, action) { [weak self] in
      // The state that says why is published after the answer has failed.
      DispatchQueue.main.async { self?.dropAnswer(ring.callId) }
    }
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    if walkieCalls[action.callUUID] != nil {
      let wasAnswered = answeredWalkie == action.callUUID
      clearWalkie(action.callUUID)
      if wasAnswered { Task { @MainActor in WalkiePhone.shared.abort() } }
      action.fulfill()
      return
    }
    let wasAnswered = answered.contains(action.callUUID)
    if !wasAnswered { answeredStore?.clear() }
    forget(action.callUUID, cause: wasAnswered ? "hangup" : "declined")
    action.fulfill()
  }

  /// The mute button of the system call UI (lock screen, Dynamic Island, headset), or JS's own request coming back.
  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    guard let ring = rings[action.callUUID] else { return action.fail() }
    live.dispatch.muted(action.callUUID, action.isMuted, action) {
      emit?("onRingMuted", ["callId": ring.callId, "muted": action.isMuted])
    }
  }

  /// The system's audio session is active for the call answered last: a doorbell's sound starts, or the walkie listens.
  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    live.dispatch.activated {
      guard let uuid = answeredWalkie, let voice = walkieCalls[uuid] else { return }
      Task { @MainActor in WalkiePhone.shared.listen(voice) }
    }
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    live.dispatch.deactivated()
  }
}

/// The walkie engine's state as the call-push handler reads it, which runs on the main queue and cannot await the
/// engine's main actor. Written only by `WalkiePhone`, on the main thread.
enum WalkieCallState {
  static var engineBusy = false
}
