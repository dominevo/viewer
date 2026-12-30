import AVFAudio
import Foundation
import os

/// The household walkie on the iPhone (planning#1305). There is no system channel: a wake arrives as a VoIP push that
/// `RingCallCenter` reports as "Interfono · <speaker>", answering it calls `listen`, and talking from the app page (or
/// holding to reply) opens the microphone through `WalkieEngine`. This class owns the engine, the identity the hub calls
/// are made as, the do-not-disturb flag and the audio session when no call owns it.
@MainActor
final class WalkiePhone {
  static let shared = WalkiePhone()

  /// The phase the engine last reported, for the module's synchronous getter (a phase sent before JS listened).
  nonisolated static let phaseMirror = WalkiePhaseMirror()

  /// Set by the Expo module while JS listens; nil otherwise.
  var emit: ((_ event: String, _ body: [String: Any]) -> Void)?

  private let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "walkie")
  private var engine: WalkieEngine?
  /// True while a CallKit call owns the audio session: this class then never deactivates it.
  private var callOwnsSession = false

  private nonisolated static let dndKey = "push-kit.walkie.dnd"
  private nonisolated static let deviceIdKey = "push-kit.walkie.deviceId"
  private nonisolated static let installationKey = "push-kit.walkie.installationId"
  nonisolated static let enabledKey = "PushKitWalkieEnabled"

  /// This install's personal device on the hub, handed over by the app once it is registered. Nil before that: the hub
  /// calls then refuse, visibly.
  nonisolated static var identity: WalkieIdentity? {
    let id = UserDefaults.standard.integer(forKey: deviceIdKey)
    guard id > 0, let installation = UserDefaults.standard.string(forKey: installationKey), !installation.isEmpty else { return nil }
    return WalkieIdentity(deviceId: id, installationId: installation)
  }

  nonisolated static func configure(deviceId: Int, installationId: String) {
    UserDefaults.standard.set(deviceId, forKey: deviceIdKey)
    UserDefaults.standard.set(installationId, forKey: installationKey)
  }

  /// The build's switch: the plugin writes it only when `walkie` is on.
  nonisolated static var isEnabled: Bool { (Bundle.main.object(forInfoDictionaryKey: enabledKey) as? Bool) == true }

  nonisolated static var doNotDisturb: Bool {
    get { UserDefaults.standard.bool(forKey: dndKey) }
    set { UserDefaults.standard.set(newValue, forKey: dndKey) }
  }

  private func makeEngine() -> WalkieEngine {
    if let engine = engine { return engine }
    let engine = WalkieEngine(
      doNotDisturb: Self.doNotDisturb, transport: WalkieURLTransport(access: Self.access),
      identity: { Self.identity }, access: Self.access)
    engine.onPhase = { [weak self] phase in
      WalkieCallState.engineBusy = phase != .idle
      Self.phaseMirror.set(Self.name(phase))
      self?.emit?("onWalkiePhase", ["phase": Self.name(phase)])
    }
    engine.onEnd = { [weak self] end in self?.finished(end) }
    self.engine = engine
    return engine
  }

  // MARK: talking from the page

  /// `false` when the microphone or the audio session refused; the page is told through `onWalkieEnded`.
  func startTalk(target: WalkieTarget) async -> Bool {
    guard await MicrophoneAccess.request() else {
      log.notice("walkie: microphone denied")
      emit?("onWalkieEnded", ["reason": "mic-denied", "notice": WalkieText.micDenied()])
      return false
    }
    do { try Self.activateSession() } catch {
      log.error("walkie: audio session refused: \(String(describing: error), privacy: .public)")
      emit?("onWalkieEnded", ["reason": "audio-session"])
      return false
    }
    makeEngine().press(target)
    return true
  }

  func stopTalk() {
    engine?.release()
  }

  /// Hold-to-reply: a talk to the device that spoke last.
  func replyTalk() async {
    guard let id = makeEngine().lastSpeakerDeviceId else {
      log.warning("walkie: reply dropped, nobody has spoken")
      return
    }
    _ = await startTalk(target: .device(id))
  }

  func targets() async -> [WalkieTargetEntry]? { await makeEngine().targets() }

  func setDoNotDisturb(_ enabled: Bool) {
    Self.doNotDisturb = enabled
    makeEngine().setDoNotDisturb(enabled)
  }

  // MARK: listening

  /// The answered call's audio session is active (CallKit's): start the listen.
  func listen(_ voice: WalkieIncoming) {
    callOwnsSession = true
    makeEngine().receive(voice)
  }

  /// In the foreground there is no ring: the voice plays directly, on a session this class activates.
  func playForeground(_ voice: WalkieIncoming) {
    do { try Self.activateSession() } catch {
      log.error("walkie: audio session refused: \(String(describing: error), privacy: .public)")
      return
    }
    makeEngine().receive(voice)
  }

  /// The call ended or reset under a listen.
  func abort() {
    callOwnsSession = false
    engine?.abort()
  }

  private func finished(_ end: WalkieEnd) {
    var body: [String: Any] = ["reason": Self.name(end)]
    if let notice = WalkieText.notice(for: end) { body["notice"] = notice }
    emit?("onWalkieEnded", body)
    RingCallCenter.shared.walkieListenEnded()
    // A doorbell call with native sound holds the session as a walkie call does.
    if !callOwnsSession, !RingCallCenter.shared.live.calls.holdsAudio {
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    callOwnsSession = false
  }

  /// The category of every walkie audio: set before the system activates the session for a call, or before we do.
  nonisolated static func configureSessionCategory() throws {
    try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
  }

  private static func activateSession() throws {
    try configureSessionCategory()
    try AVAudioSession.sharedInstance().setActive(true)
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
  private nonisolated static let access: @Sendable () async -> WalkieAccess? = {
    guard let config = try? PushKitConfig.load() else { return nil }
    let slots = [PushSlot.legacy] + PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
    for slot in slots {
      guard let credentials = ApiCredentials.stored(config: config, slot: slot), !credentials.isExpired(at: Date()) else { continue }
      return WalkieAccess(hub: credentials.endpoint, token: credentials.token)
    }
    return nil
  }
}
