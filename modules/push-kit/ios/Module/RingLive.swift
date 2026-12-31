import AVFoundation
import DominevoLiveCall
import Foundation
import UIKit

/// The native sound of the doorbell calls, for the ring: it gives `DoorbellCalls` the phone's clock, audio, network and
/// credential, and carries what it says back to CallKit and to JavaScript on the main queue. It does nothing for a ring
/// unless the phone's live protocol was the hub's when it rang.
final class RingLive {
  private let queue = DispatchQueue(label: "push-kit.live-call")
  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "ring-call", source: "app")
  private let sender = HubSender()
  /// The last word on each call, for a JavaScript side that was not listening. Main queue.
  private var states: [String: [String: Any]] = [:]
  /// Which failed calls went to a notification. Main queue.
  private var telling = FailureTelling()
  private unowned let center: RingCallCenter

  init(center: RingCallCenter) { self.center = center }

  /// What the system's call layer says about calls, routed to their owner. Main queue.
  lazy var dispatch = DoorbellDispatch(
    calls: calls, onMain: { run in DispatchQueue.main.async(execute: run) },
    releaseSession: { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) })

  /// Main queue.
  lazy var calls = DoorbellCalls(
    queue: SystemCallClock(queue: queue),
    isChosen: { LiveProtocolChoice().isHub },
    audio: { [queue] in EngineCallAudio(queue: queue) },
    carriers: CarrierMakers.system(queue: queue, peer: { RtcChannelPeer() }),
    passes: { [weak self] verb, ring, answered in
      guard let self else { return answered(nil, Data(), nil) }
      self.ask(verb, ring, answered)
    },
    send: { [sender] request, answered in sender.send(request, answered) },
    prepareAudio: { [log] camera in
      do { try CallAudioSession.prepare() } catch {
        log.error("ring call: the audio category was refused", ["deviceId": camera, "error": "\(error)"])
      }
    },
    system: self,
    log: { [log] line, camera in log.info("ring \(line)", ["deviceId": camera]) })

  func state(callId: String) -> [String: Any]? { states[callId] }

  /// The pass goes with the device credential of the hub whose key opened the ring, and over https only.
  private func ask(
    _ verb: CallLiveVerb, _ ring: DoorbellRing, _ answered: @escaping (Int?, Data, URL?) -> Void
  ) {
    let wanted: CallLiveRequest.Verb
    switch verb {
    case .get: wanted = .get
    case .answered: wanted = .answered
    case .hangUp: wanted = .hangUp
    }
    guard let key = ring.hubKey, let config = try? PushKitConfig.load() else { return answered(nil, Data(), nil) }
    let slot = PushSlot(id: key)
    CallLiveRequest.ask(
      callId: ring.callId, verb: wanted, credentials: ApiCredentials.stored(config: config, slot: slot),
      send: { [sender] request, done in sender.send(request, done) },
      refused: RegistrationStore(config: config, slot: slot).credentialRefused()
    ) { [log] status, body, asked in
      if asked == nil { log.warning("ring call: no device credential over https for this hub", ["deviceId": ring.camera]) }
      answered(status, body, asked)
    }
  }

  private static func word(_ state: LiveCallState) -> String {
    switch state {
    case .preparing: return "preparing"
    case .ringing: return "ringing"
    case .connecting: return "connecting"
    case .live: return "live"
    case .reconnecting: return "reconnecting"
    case .ended: return "ended"
    }
  }
}

extension RingLive: CallSystem {
  func end(_ uuid: UUID, _ how: SystemCallEnd) {
    DispatchQueue.main.async { self.center.endedByCall(uuid, how == .failed ? .failed : .remoteEnded) }
  }

  func mute(_ uuid: UUID, muted: Bool) {
    DispatchQueue.main.async { self.center.showMuted(uuid, muted: muted) }
  }

  func state(_ state: DoorbellState) {
    var body: [String: Any] = [
      "callId": state.ring.callId, "deviceId": state.ring.camera, "state": Self.word(state.status.state),
      "muted": state.status.isMuted, "route": state.status.route.rawValue,
      "microphoneDenied": state.status.isMicrophoneDenied, "sound": state.status.sound.rawValue,
      "needsPass": state.needsPass, "tellsHub": state.tellsHub,
    ]
    if let end = state.end { body["end"] = end }
    if let failure = state.failure { body["failure"] = failure.rawValue }
    DispatchQueue.main.async {
      if let failure = state.failure { self.tell(state.ring, failure) }
      self.states[state.ring.callId] = body
      self.center.emit?("onRingCall", body)
    }
  }

  /// Main queue.
  func isSaidByPage(_ callId: String) -> Bool { telling.isSaidByPage(callId) }

  /// Once per call. With the app on screen it is the screen that says it. Main queue.
  private func tell(_ ring: DoorbellRing, _ failure: CallFailure) {
    telling.tell(ring.callId, isAppOnScreen: UIApplication.shared.applicationState == .active) {
      log.info("ring: the call failed (\(failure.rawValue)), told by notification", ["deviceId": ring.camera])
      RingFailureNotice(
        callId: ring.callId, camera: ring.camera,
        cameraName: center.rings[ring.uuid]?.displayName ?? RingConfig.callerLabel, hubKey: ring.hubKey,
        failure: failure.rawValue)?.post(to: SystemRingNoticeCenter())
    }
  }

  func talkRefused(_ ring: DoorbellRing, _ reason: TalkRefusal) {
    let body: [String: Any] = ["callId": ring.callId, "deviceId": ring.camera, "reason": reason.rawValue]
    DispatchQueue.main.async { self.center.emit?("onRingTalkRefused", body) }
  }
}
