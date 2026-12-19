import AVFoundation
import CallKit
import Foundation
import PushKit
import SwiftUI
import WatchKit
import os

// The watch end of the household walkie (planning#1305): a VoIP push wakes the app, is reported to CallKit as
// "Interfono · <speaker>", and answering opens the listen. The watch has its own key (the hub seals the wake for it) and
// its own call-push token; both travel to the phone, whose JS registers them with the hub.

/// `WalkieTransport` over the watch's hub client: the refresh, the address failover and the unpair rules are `WatchHub`'s.
struct WatchWalkieTransport: WalkieTransport {
  func send(_ call: WalkieCall) async -> WalkieReply {
    let base = BaseBox()
    let result = await WatchHub.shared.authorized(plane: .controls) { hub, token in
      base.set(hub)
      return WalkieWire.urlRequest(hub: hub, token: token, call: call)
    }
    guard case .response(let data, let http) = result else { return WalkieReply(status: 0) }
    return WalkieReply(status: http.statusCode, data: data, hub: base.value)
  }

  private final class BaseBox: @unchecked Sendable {
    private let lock = NSLock()
    private var url: URL?
    func set(_ value: URL) { lock.withLock { url = value } }
    var value: URL? { lock.withLock { url } }
  }
}

/// The watch's own personal device: its pairing record plus the keychain installation id.
enum WatchWalkieIdentity {
  static func current() async -> WalkieIdentity? {
    guard let record = await WatchHub.shared.record(), let installation = await WatchHub.shared.installationId() else { return nil }
    return WalkieIdentity(deviceId: record.deviceId, installationId: installation)
  }
}

enum WatchWalkieAccess {
  /// The address and token the sockets use: the credential is refreshed first when it is due.
  static func current() async -> WalkieAccess? {
    await WatchHub.shared.refreshIfDue()
    guard let record = await WatchHub.shared.record(), let hub = WatchHubWire.hubURL(record.hubBase) else { return nil }
    return WalkieAccess(hub: hub, token: record.credential.token)
  }
}

/// The watch's own wake key: generated once, kept in the shared keychain group under a slot of its own.
enum WatchWalkieKeys {
  private static let slot = PushSlot(id: "watch-walkie")

  static func publicKey() -> PushPublicKey? {
    guard let config = try? PushKitConfig.load() else { return nil }
    let pair = PushKeyPair(config: config, slot: slot)
    do {
      let key = try pair.ensure()
      try pair.commit(fingerprint: key.fingerprint)
      return key
    } catch {
      Logger(subsystem: "walkie", category: "keys").error("watch key unavailable: \(String(describing: error), privacy: .public)")
      return nil
    }
  }

  static func decrypt(_ sealed: String) throws -> Data {
    guard let config = try? PushKitConfig.load() else { throw EnvelopeError.keyUnwrapFailed }
    let registration = RegistrationStore(config: config, slot: slot)
    let pems = [try registration.privateKeyPem(), try registration.previousPrivateKeyPem()].compactMap { $0 }
    return try FallbackEnvelopeDecryptor(privateKeyPEMs: pems).decrypt(sealed)
  }
}

/// The call-push registry, the system call and the engine, for the life of the process.
@MainActor
final class WalkieWatch: NSObject {
  static let shared = WalkieWatch()

  private let log = Logger(subsystem: "walkie", category: "watch")
  private let holder = "walkie"
  private var registry: PKPushRegistry?
  private var provider: CXProvider?
  private var voipToken: String? = UserDefaults.standard.string(forKey: WalkieWatch.tokenKey)
  private var calls: [UUID: WalkieIncoming] = [:]
  private var answered: UUID?
  private static let tokenKey = "watch.walkie.voipToken"

  lazy var engine: WalkieEngine = {
    let engine = WalkieEngine(
      doNotDisturb: UserDefaults.standard.bool(forKey: "watch.walkie.dnd"), transport: WatchWalkieTransport(),
      identity: { await WatchWalkieIdentity.current() }, access: { await WatchWalkieAccess.current() })
    engine.onPhase = { [weak self] phase in self?.phaseChanged(phase) }
    engine.onEnd = { [weak self] _ in self?.endCall() }
    return engine
  }()

  /// Idempotent. Called at launch: a call push that opens the app arrives before any view.
  func start() {
    guard registry == nil else { return }
    let configuration = CXProviderConfiguration()
    configuration.supportsVideo = false
    configuration.maximumCallGroups = 1
    configuration.maximumCallsPerCallGroup = 1
    configuration.supportedHandleTypes = [.generic]
    configuration.includesCallsInRecents = false
    let provider = CXProvider(configuration: configuration)
    provider.setDelegate(self, queue: .main)
    self.provider = provider
    let registry = PKPushRegistry(queue: .main)
    registry.delegate = self
    registry.desiredPushTypes = [.voIP]
    self.registry = registry
    log.info("walkie: call push registry started")
    shareRegistration()
  }

  /// Hands the phone what its JS needs for `registerPush({ watch })`: the call token and the public half of the key.
  func shareRegistration() {
    guard let token = voipToken, let key = WatchWalkieKeys.publicKey() else { return }
    ProbeLink.shared.sendFavouriteEdit([
      "kind": "walkie-watch", "voipToken": token, "publicKeyJwk": key.jwk, "keyFingerprint": key.fingerprint,
    ])
  }

  // MARK: talking from the page

  func press(_ target: WalkieTarget) async {
    guard await MicrophoneAccess.request() else {
      log.notice("walkie: microphone denied")
      return
    }
    do { try LiveAudioSession.acquire(holder) } catch {
      log.error("walkie: audio session refused: \(String(describing: error), privacy: .public)")
      return
    }
    engine.press(target)
  }

  func release() { engine.release() }

  /// The targets the hub lists, handed to the walkie complications' edit sheet; nil when the hub did not answer.
  func loadTargets() async -> [WalkieTargetEntry]? {
    guard let entries = await engine.targets() else { return nil }
    WatchComplicationSync.record(talkTargets: entries)
    return entries
  }

  /// Hold-to-reply: the watch talks to whoever spoke last.
  func reply() async {
    guard let id = engine.lastSpeakerDeviceId else {
      log.warning("walkie: reply dropped, nobody has spoken")
      return
    }
    await press(.device(id))
  }

  var onPhaseChange: ((WalkiePhase) -> Void)?

  private func phaseChanged(_ phase: WalkiePhase) {
    onPhaseChange?(phase)
    if case .idle = phase, answered == nil { LiveAudioSession.release(holder) }
  }

  private func endCall() {
    if let uuid = answered {
      provider?.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
      calls[uuid] = nil
      answered = nil
    }
  }

  // MARK: the push

  private func update(_ speaker: String?) -> CXCallUpdate {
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

  /// Every call push is reported, then (when it cannot ring) ended at once: the system punishes an unreported one.
  private func reportAndEnd(_ speaker: String?, why: String, completion: @escaping () -> Void) {
    guard let provider = provider else { return completion() }
    log.warning("walkie: push not played, \(why, privacy: .public); reported and ended")
    let uuid = UUID()
    provider.reportNewIncomingCall(with: uuid, update: update(speaker)) { _ in
      provider.reportCall(with: uuid, endedAt: Date(), reason: .failed)
      completion()
    }
  }

  fileprivate func receive(payload: [AnyHashable: Any], completion: @escaping () -> Void) {
    switch WalkieWire.parseWake(userInfo: payload, decrypt: WatchWalkieKeys.decrypt) {
    case .invalid(let why):
      reportAndEnd(nil, why: why.rawValue, completion: completion)
    case .voice(let voice):
      if engine.doNotDisturb {
        return reportAndEnd(voice.speakerName, why: "do not disturb", completion: completion)
      }
      if engine.phase != .idle {
        return reportAndEnd(voice.speakerName, why: "busy", completion: completion)
      }
      if WKApplication.shared().applicationState == .active {
        playForeground(voice, completion: completion)
        return
      }
      let uuid = UUID()
      calls[uuid] = voice
      provider?.reportNewIncomingCall(with: uuid, update: update(voice.speakerName)) { [weak self] error in
        Task { @MainActor in
          if let error = error {
            self?.log.warning("walkie: the system refused the call: \(String(describing: error), privacy: .public)")
            self?.calls[uuid] = nil
          }
          completion()
        }
      }
    }
  }

  /// In the foreground there is no ring: the call is reported (the push contract) and ended at once, and the voice plays.
  private func playForeground(_ voice: WalkieIncoming, completion: @escaping () -> Void) {
    reportAndEnd(voice.speakerName, why: "foreground, playing directly") { [weak self] in
      completion()
      guard let self = self else { return }
      do { try LiveAudioSession.acquire(self.holder) } catch {
        self.log.error("walkie: audio session refused: \(String(describing: error), privacy: .public)")
        return
      }
      self.engine.receive(voice)
    }
  }
}

extension WalkieWatch: PKPushRegistryDelegate {
  nonisolated func pushRegistry(_ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials, for type: PKPushType) {
    let hex = pushCredentials.token.map { String(format: "%02x", $0) }.joined()
    Task { @MainActor in
      self.voipToken = hex
      UserDefaults.standard.set(hex, forKey: Self.tokenKey)
      self.shareRegistration()
    }
  }

  nonisolated func pushRegistry(
    _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType,
    completion: @escaping () -> Void
  ) {
    let dictionary = payload.dictionaryPayload
    Task { @MainActor in self.receive(payload: dictionary, completion: completion) }
  }

  nonisolated func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    Task { @MainActor in
      self.voipToken = nil
      UserDefaults.standard.removeObject(forKey: Self.tokenKey)
    }
  }
}

extension WalkieWatch: CXProviderDelegate {
  nonisolated func providerDidReset(_ provider: CXProvider) {
    Task { @MainActor in
      self.calls.removeAll()
      self.answered = nil
      self.engine.abort()
    }
  }

  nonisolated func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    Task { @MainActor in
      self.answered = action.callUUID
      action.fulfill()
    }
  }

  nonisolated func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    Task { @MainActor in
      self.calls[action.callUUID] = nil
      if self.answered == action.callUUID {
        self.answered = nil
        self.engine.abort()
      }
      action.fulfill()
    }
  }

  /// The system's audio session is active for the answered call: the listen may start.
  nonisolated func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    Task { @MainActor in
      guard let uuid = self.answered, let voice = self.calls[uuid] else {
        self.log.warning("walkie: audio session active with no answered call")
        return
      }
      LiveAudioSession.adopt(self.holder)
      self.engine.receive(voice)
    }
  }

  nonisolated func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    Task { @MainActor in LiveAudioSession.release(self.holder) }
  }
}

// MARK: the page

@MainActor
final class WalkiePageModel: ObservableObject {
  enum Load: Equatable { case loading, failed, loaded([WalkieTargetEntry]) }

  @Published private(set) var load: Load = .loading
  @Published private(set) var phase: WalkiePhase = .idle
  @Published private(set) var notice: String?
  @Published private(set) var refreshing = false
  private var holding: WalkieTarget?

  func refresh() async {
    let walkie = WalkieWatch.shared
    walkie.onPhaseChange = { [weak self] phase in self?.phase = phase }
    // One read at a time for every caller (appearing and the button); a caller that arrives meanwhile has nothing to add.
    guard !refreshing else { return }
    refreshing = true
    defer { refreshing = false }
    let entries = await walkie.loadTargets()
    // A cancelled read (the page went away) changes nothing.
    guard !Task.isCancelled else { return }
    if let entries {
      load = .loaded(entries)
    } else if case .loading = load {
      // Only a first load may become `.failed`: a list already shown survives a refresh that got no answer.
      load = .failed
    }
  }

  /// The refresh button: the same read as appearing, one at a time.
  func manualRefresh() {
    guard WatchHomeRefresh.manualRefreshAllowed(inFlight: refreshing) else { return }
    Task { await refresh() }
  }

  func press(_ target: WalkieTarget) {
    guard holding == nil else { return }
    holding = target
    notice = nil
    Task { await WalkieWatch.shared.press(target) }
  }

  func reply() {
    guard holding == nil else { return }
    holding = .device(0)
    notice = nil
    Task { await WalkieWatch.shared.reply() }
  }

  func release() {
    guard holding != nil else { return }
    holding = nil
    WalkieWatch.shared.release()
  }
}

struct WalkiePage: View {
  @StateObject private var model = WalkiePageModel()

  var body: some View {
    List {
      if WalkieWatch.shared.engine.lastSpeakerDeviceId != nil {
        ReplyRow(model: model)
      }
      switch model.load {
      case .loading: ProgressView()
      case .failed: Text(WalkieText.loadFailed()).foregroundStyle(WatchPalette.muted)
      case .loaded(let entries) where entries.isEmpty: Text(WalkieText.empty()).foregroundStyle(WatchPalette.muted)
      case .loaded(let entries):
        ForEach(entries) { entry in
          WalkieRow(entry: entry, model: model)
        }
      }
    }
    .navigationTitle(WalkieText.title())
    .refreshButton(refreshing: model.refreshing) { model.manualRefresh() }
    .task { await model.refresh() }
  }
}

/// The page a walkie complication opens: the one target's hold-to-talk button. Opening it never starts a talk.
struct WalkieTargetPage: View {
  let target: WalkieTarget
  @StateObject private var model = WalkiePageModel()

  var body: some View {
    List {
      switch model.load {
      case .loading: ProgressView()
      case .failed: Text(WalkieText.loadFailed()).foregroundStyle(WatchPalette.muted)
      case .loaded(let entries):
        if let entry = entries.first(where: { $0.target == target }) {
          WalkieRow(entry: entry, model: model).disabled(!entry.available)
        } else {
          Text(WalkieText.notice(for: .refused(.noTarget)) ?? WalkieText.empty()).foregroundStyle(WatchPalette.muted)
        }
      }
    }
    .navigationTitle(WalkieText.title())
    .refreshButton(refreshing: model.refreshing) { model.manualRefresh() }
    .task { await model.refresh() }
  }
}

private struct ReplyRow: View {
  @ObservedObject var model: WalkiePageModel
  @State private var held = false

  var body: some View {
    CatalogLabel(WalkieText.reply(), key: "reply")
      .foregroundStyle(held ? WatchPalette.danger : WatchPalette.foreground)
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(Rectangle())
      .onLongPressGesture(minimumDuration: .infinity, maximumDistance: 60) {
      } onPressingChanged: { pressing in
        held = pressing
        if pressing { model.reply() } else { model.release() }
      }
      .accessibilityHint(WalkieText.hold())
  }
}

private struct WalkieRow: View {
  let entry: WalkieTargetEntry
  @ObservedObject var model: WalkiePageModel
  @State private var held = false

  var body: some View {
    // An unavailable device is shown, greyed, with the hub's reason, and its press never reaches the model.
    VStack(alignment: .leading, spacing: 2) {
      CatalogLabel(entry.name, key: "mic")
        .foregroundStyle(entry.available ? (held ? WatchPalette.danger : WatchPalette.foreground) : WatchPalette.muted)
      if !entry.available {
        Text(WalkieText.unavailable(entry.reason)).font(.footnote).foregroundStyle(WatchPalette.muted)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .contentShape(Rectangle())
    .onLongPressGesture(minimumDuration: .infinity, maximumDistance: 60) {
    } onPressingChanged: { pressing in
      guard entry.available else { return }
      held = pressing
      if pressing { model.press(entry.target) } else { model.release() }
    }
    .accessibilityHint(entry.available ? WalkieText.hold() : WalkieText.unavailable(entry.reason))
  }
}
