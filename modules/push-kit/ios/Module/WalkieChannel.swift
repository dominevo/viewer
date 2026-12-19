import AVFAudio
import Foundation
import PushToTalk
import UIKit
import os

/// The household walkie on the iPhone (planning#1305): one "Dominevo" Push to Talk channel joined at launch. The system
/// owns the audio session and wakes the app on a `pushtotalk` push even when it is terminated; this class answers the
/// system's callbacks and hands the voice to `WalkieEngine`, which does the IO.
///
/// Every `PTChannelManager` callback arrives on an arbitrary queue. `incomingPushResult` must answer synchronously, so
/// it reads only thread-safe state (the keychain and one `UserDefaults` flag); everything else hops to the main actor.
@available(iOS 16.0, *)
final class WalkieChannel: NSObject {
  static let shared = WalkieChannel()

  /// Set by the Expo module while JS listens; nil otherwise.
  var emit: ((_ event: String, _ body: [String: Any]) -> Void)?

  private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "walkie")
  private var manager: PTChannelManager?
  private var engine: WalkieEngine?
  private var joined = false
  private var pendingTalk: WalkieTarget?
  private var pendingVoice: WalkieIncoming?
  private var token: String?
  private var rejoining = false

  private static let channelKey = "push-kit.walkie.channel"
  private static let tokenKey = "push-kit.walkie.token"
  private static let dndKey = "push-kit.walkie.dnd"
  private static let deviceIdKey = "push-kit.walkie.deviceId"
  private static let installationKey = "push-kit.walkie.installationId"

  /// This install's personal device on the hub, handed over by the app once it is registered. Nil before that: the hub
  /// calls then refuse, visibly.
  static var identity: WalkieIdentity? {
    let id = UserDefaults.standard.integer(forKey: deviceIdKey)
    guard id > 0, let installation = UserDefaults.standard.string(forKey: installationKey), !installation.isEmpty else { return nil }
    return WalkieIdentity(deviceId: id, installationId: installation)
  }

  static func configure(deviceId: Int, installationId: String) {
    UserDefaults.standard.set(deviceId, forKey: deviceIdKey)
    UserDefaults.standard.set(installationId, forKey: installationKey)
  }

  /// The Push to Talk background mode is the build's switch: the plugin writes it only when `walkie` is on.
  static var isEnabled: Bool {
    ((Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]) ?? []).contains("push-to-talk")
  }

  private static var channelUUID: UUID {
    if let text = UserDefaults.standard.string(forKey: channelKey), let id = UUID(uuidString: text) { return id }
    let id = UUID()
    UserDefaults.standard.set(id.uuidString, forKey: channelKey)
    return id
  }

  private static var doNotDisturb: Bool {
    get { UserDefaults.standard.bool(forKey: dndKey) }
    set { UserDefaults.standard.set(newValue, forKey: dndKey) }
  }

  private var descriptor: PTChannelDescriptor { PTChannelDescriptor(name: WalkieText.channelName, image: Self.appIcon) }

  /// The app's own icon, so the system's channel screen shows the Dominevo logo instead of a letter. Read from the
  /// Info.plist the asset catalog generates (a documented type boundary); absent, the system draws its letter.
  private static let appIcon: UIImage? = {
    guard let icons = Bundle.main.infoDictionary?["CFBundleIcons"] as? [String: Any],
          let primary = icons["CFBundlePrimaryIcon"] as? [String: Any],
          let name = (primary["CFBundleIconFiles"] as? [String])?.last
    else { return nil }
    return UIImage(named: name)
  }()

  // MARK: start

  /// Idempotent. Called from the app delegate subscriber: a push that launches a terminated app arrives before JS.
  func start() {
    guard Self.isEnabled, manager == nil else { return }
    Task { @MainActor in
      do {
        let manager = try await PTChannelManager.channelManager(delegate: self, restorationDelegate: self)
        self.manager = manager
        self.token = UserDefaults.standard.string(forKey: Self.tokenKey)
        if !Self.doNotDisturb { self.join() }
        self.log.info("walkie: channel manager started")
      } catch {
        self.log.error("walkie: channel manager failed: \(String(describing: error), privacy: .public)")
      }
    }
  }

  private func join() {
    guard let manager = manager, !joined else { return }
    manager.requestJoinChannel(channelUUID: Self.channelUUID, descriptor: descriptor)
  }

  @MainActor private func makeEngine() -> WalkieEngine {
    if let engine = engine { return engine }
    let engine = WalkieEngine(
      doNotDisturb: Self.doNotDisturb, transport: WalkieURLTransport(access: Self.access),
      identity: { Self.identity }, access: Self.access)
    engine.onPhase = { [weak self] phase in self?.emit?("onWalkiePhase", ["phase": Self.name(phase)]) }
    engine.onEnd = { [weak self] end in self?.finished(end) }
    self.engine = engine
    return engine
  }

  // MARK: JS

  /// The channel's ephemeral token (hex): what the hub's `registerPush` carries as `pttToken`.
  var pushToTalkToken: String? { token ?? UserDefaults.standard.string(forKey: Self.tokenKey) }

  @MainActor func startTalk(target: WalkieTarget) {
    guard let manager = manager, joined else {
      log.warning("walkie: talk refused, the channel is not joined")
      emit?("onWalkieEnded", ["reason": "not-joined"])
      return
    }
    pendingTalk = target
    manager.requestBeginTransmitting(channelUUID: Self.channelUUID)
  }

  @MainActor func stopTalk() {
    pendingTalk = nil
    engine?.release()
    manager?.stopTransmitting(channelUUID: Self.channelUUID)
  }

  /// The relay answered 410 for the channel token: forget it and join again, which makes the system issue a new one.
  @MainActor func rejoin() {
    token = nil
    UserDefaults.standard.removeObject(forKey: Self.tokenKey)
    guard let manager = manager, joined else { return join() }
    rejoining = true
    manager.leaveChannel(channelUUID: Self.channelUUID)
  }

  @MainActor func setDoNotDisturb(_ enabled: Bool) {
    Self.doNotDisturb = enabled
    makeEngine().setDoNotDisturb(enabled)
    if enabled {
      if joined { manager?.leaveChannel(channelUUID: Self.channelUUID) }
    } else {
      join()
    }
  }

  var isDoNotDisturb: Bool { Self.doNotDisturb }

  /// Hold-to-reply: a talk to the device that spoke last.
  @MainActor func replyTalk() {
    guard let id = makeEngine().lastSpeakerDeviceId else {
      log.warning("walkie: reply dropped, nobody has spoken")
      return
    }
    startTalk(target: .device(id))
  }

  @MainActor func targets() async -> [WalkieTargetEntry]? { await makeEngine().targets() }

  // MARK: ending

  @MainActor private func finished(_ end: WalkieEnd) {
    var body: [String: Any] = ["reason": Self.name(end)]
    if let notice = WalkieText.notice(for: end) { body["notice"] = notice }
    emit?("onWalkieEnded", body)
    manager?.stopTransmitting(channelUUID: Self.channelUUID)
    manager?.setActiveRemoteParticipant(nil, channelUUID: Self.channelUUID)
  }

  private static func name(_ phase: WalkiePhase) -> String {
    switch phase {
    case .idle: return "idle"
    case .requesting: return "requesting"
    case .talking: return "talking"
    case .receiving: return "receiving"
    case .ended: return "ended"
    }
  }

  private static func name(_ end: WalkieEnd) -> String {
    switch end {
    case .refused(let refusal): return "refused:\(refusal)"
    case .failed: return "failed"
    case .remoteEnded: return "remote-ended"
    case .revoked: return "revoked"
    case .listenFailed: return "listen-failed"
    case .sendFailed: return "send-failed"
    }
  }

  // MARK: credential

  /// The first registration slot holding a credential that is still alive.
  private static let access: @Sendable () async -> WalkieAccess? = {
    guard let config = try? PushKitConfig.load() else { return nil }
    let slots = [PushSlot.legacy] + PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
    for slot in slots {
      guard let credentials = ApiCredentials.stored(config: config, slot: slot), !credentials.isExpired(at: Date()) else { continue }
      return WalkieAccess(hub: credentials.endpoint, token: credentials.token)
    }
    return nil
  }
}

@available(iOS 16.0, *)
extension WalkieChannel: PTChannelRestorationDelegate {
  func channelDescriptor(restoredChannelUUID channelUUID: UUID) -> PTChannelDescriptor { descriptor }
}

@available(iOS 16.0, *)
extension WalkieChannel: PTChannelManagerDelegate {
  func channelManager(_ channelManager: PTChannelManager, didJoinChannel channelUUID: UUID, reason: PTChannelJoinReason) {
    joined = true
    log.info("walkie: joined (\(String(describing: reason), privacy: .public))")
    emit?("onWalkieJoined", ["joined": true])
  }

  func channelManager(_ channelManager: PTChannelManager, didLeaveChannel channelUUID: UUID, reason: PTChannelLeaveReason) {
    joined = false
    log.info("walkie: left (\(String(describing: reason), privacy: .public))")
    emit?("onWalkieJoined", ["joined": false])
    if rejoining {
      rejoining = false
      if !Self.doNotDisturb { join() }
    }
  }

  func channelManager(_ channelManager: PTChannelManager, failedToJoinChannel channelUUID: UUID, error: Error) {
    log.error("walkie: join failed: \(String(describing: error), privacy: .public)")
  }

  func channelManager(_ channelManager: PTChannelManager, failedToLeaveChannel channelUUID: UUID, error: Error) {
    log.error("walkie: leave failed: \(String(describing: error), privacy: .public)")
  }

  func channelManager(_ channelManager: PTChannelManager, receivedEphemeralPushToken pushToken: Data) {
    let hex = pushToken.map { String(format: "%02x", $0) }.joined()
    token = hex
    UserDefaults.standard.set(hex, forKey: Self.tokenKey)
    emit?("onWalkieToken", ["token": hex])
  }

  /// Runs in the background, possibly with no JS and no UI. Every wake that cannot be played leaves the channel (the
  /// system requires an answer); each refusal is logged with its reason.
  func incomingPushResult(channelManager: PTChannelManager, channelUUID: UUID, pushPayload: [String: Any]) -> PTPushResult {
    guard !Self.doNotDisturb else {
      log.warning("walkie: push refused, do not disturb")
      return .leaveChannel
    }
    guard let config = try? PushKitConfig.load() else {
      log.error("walkie: push dropped, no kit configuration")
      return .leaveChannel
    }
    let candidates = (try? PushKeyResolver(config: config).candidates(fingerprint: pushPayload["f"] as? String)) ?? []
    switch WalkieWire.parseWake(userInfo: pushPayload, decrypt: { try PushKeyResolver.decrypt($0, candidates: candidates).data }) {
    case .invalid(let why):
      log.warning("walkie: push dropped, \(why.rawValue, privacy: .public)")
      return .leaveChannel
    case .voice(let voice):
      pendingVoice = voice
      let name = WalkieText.speaker(voice.speakerName)
      return .activeRemoteParticipant(PTParticipant(name: name, image: nil))
    }
  }

  func channelManager(_ channelManager: PTChannelManager, channelUUID: UUID, didBeginTransmittingFrom source: PTChannelTransmitRequestSource) {
    log.info("walkie: transmit began")
  }

  func channelManager(_ channelManager: PTChannelManager, channelUUID: UUID, didEndTransmittingFrom source: PTChannelTransmitRequestSource) {
    Task { @MainActor in self.engine?.release() }
  }

  func channelManager(_ channelManager: PTChannelManager, failedToBeginTransmittingInChannel channelUUID: UUID, error: Error) {
    log.error("walkie: transmit refused: \(String(describing: error), privacy: .public)")
    pendingTalk = nil
    emit?("onWalkieEnded", ["reason": "transmit-refused"])
  }

  func channelManager(_ channelManager: PTChannelManager, failedToStopTransmittingInChannel channelUUID: UUID, error: Error) {
    log.warning("walkie: stop transmit failed: \(String(describing: error), privacy: .public)")
  }

  /// The system's audio session is active: now the microphone or the speaker may run.
  func channelManager(_ channelManager: PTChannelManager, didActivate audioSession: AVAudioSession) {
    Task { @MainActor in
      let engine = self.makeEngine()
      if let target = self.pendingTalk {
        self.pendingTalk = nil
        engine.press(target)
      } else if let voice = self.pendingVoice {
        self.pendingVoice = nil
        engine.receive(voice)
      } else {
        self.log.warning("walkie: audio session active with nothing to do")
      }
    }
  }

  func channelManager(_ channelManager: PTChannelManager, didDeactivate audioSession: AVAudioSession) {
    Task { @MainActor in self.engine?.abort() }
  }
}
