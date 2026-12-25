import ActivityKit
import Foundation
import UIKit

/// The app's half of the Live Activity (planning#1596), native from end to end: a start push wakes a terminated app in the
/// background, before and without any React Native code, and leaves it a few seconds to give the relay the new activity's token.
///
/// - the push-to-start token goes to every hub's registration on the relay;
/// - each activity's update token goes to the registration its content is sealed for;
/// - an activity that ended or was dismissed is told to the relay, which forgets its token;
/// - pictures named by the content are stored in the app group: the activity itself has no network.
///
/// Every step is a line in the diagnostic log, never with a token: the log is how the trial's questions are answered.
@available(iOS 18.0, *)
@MainActor
final class LiveProgressCenter {
  static let shared = LiveProgressCenter()

  private typealias Live = Activity<DominevoLiveAttributes>

  private let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "live", source: "app")
  private let ledger = LiveSentLedger()
  private let reporter = LiveReporter(
    client: LiveRelayClient(http: URLSessionHTTP()) { keyId, hash in
      guard let config = try? PushKitConfig.load() else { throw AppAttestError.unsupported }
      return try await AppAttestSession(
        config: config, store: KeychainSecretStore(accessGroup: nil), backend: DeviceCheckAppAttest()
      ).assert(keyId: keyId, clientDataHashBase64: hash)
    })
  private let launchedAt = Date()
  private var startToken: String?
  private var followed = Set<String>()
  /// The update token last handed on, per activity: the same one comes from its property and from its sequence.
  private var updateTokens: [String: Data] = [:]
  /// When the running activities are read again after a launch. An activity that appears between the first read and the moment
  /// the system's sequence is listening is in neither: seen on a simulator within the first 100 ms.
  private static let sweeps: [TimeInterval] = [0.5, 2, 5]
  private var started = false

  private init() {}

  /// At launch, whoever launched the app: the person, or iOS for a start push.
  func start() {
    guard !started else { return }
    started = true
    let running = Live.activities
    log.info(
      "live: watching",
      [
        "launch": Self.appState, "enabled": ActivityAuthorizationInfo().areActivitiesEnabled, "running": running.count,
        "sessions": sessions().count,
      ])
    log.flush()
    running.forEach(follow)
    Task {
      for await activity in Live.activityUpdates { follow(activity) }
    }
    Task {
      for pause in Self.sweeps {
        do { try await Task.sleep(nanoseconds: UInt64(pause * 1_000_000_000)) } catch { return }
        Live.activities.forEach(follow)
      }
    }
    // Nobody ever stops listening: the centre lives as long as the process.
    NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in
      Task { @MainActor in Live.activities.forEach(LiveProgressCenter.shared.follow) }
    }
    if let token = Live.pushToStartToken { took(startToken: token) }
    Task {
      for await token in Live.pushToStartTokenUpdates { took(startToken: token) }
    }
    Task {
      for await enabled in ActivityAuthorizationInfo().activityEnablementUpdates {
        note("live: allowed in iOS Settings changed", ["enabled": enabled])
      }
    }
  }

  /// The app registered with a hub: from now on native code can speak to the relay for it.
  func sessionStored(slot: PushSlot) {
    notePublicKey(slot)
    sendStartToken()
    for activity in Live.activities { if let token = activity.pushToken { send(updateToken: token, of: activity) } }
  }

  /// The PUBLIC half of the push key, once per key: a test sender seals for it without asking the hub. Public material.
  private func notePublicKey(_ slot: PushSlot) {
    guard let config = try? PushKitConfig.load(),
      let pem = (try? RegistrationStore(config: config, slot: slot).privateKeyPem()) ?? nil,
      let key = try? PushKeyPair.publicKey(fromPEM: pem), WidgetLogOnce.first("live-key|\(key.fingerprint)")
    else { return }
    note("live: public key of this phone", ["fingerprint": key.fingerprint, "jwk": key.jwk])
  }

  /// A hub was signed out: its cards cannot be opened any more, and must not stay on the Lock Screen.
  func endOrphans() {
    guard let config = try? PushKitConfig.load() else { return }
    let index = PushKeyIndex(config: config, store: KeychainSecretStore(config: config))
    for activity in Live.activities where index.slot(forFingerprint: activity.attributes.f) == nil {
      note("live: ending a card of a signed out hub", ["activity": Self.short(activity)])
      Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
  }

  // MARK: Start token

  private func took(startToken data: Data) {
    let token = WidgetPushToken.hex(data)
    guard token != startToken else { return }
    startToken = token
    note("live: push-to-start token received", ["bytes": data.count])
    sendStartToken()
  }

  private func sendStartToken() {
    guard let startToken else { return }
    for (_, session) in sessions() { send(.startToken(startToken), session: session, about: [:]) }
  }

  // MARK: Activities

  private func follow(_ activity: Live) {
    guard followed.insert(activity.id).inserted else { return }
    note(
      "live: activity seen",
      ["activity": Self.short(activity), "state": "\(activity.activityState)", "hasToken": activity.pushToken != nil])
    if let token = activity.pushToken { took(updateToken: token, of: activity) }
    fetchPictures(of: activity)
    Task {
      for await token in activity.pushTokenUpdates { took(updateToken: token, of: activity) }
    }
    Task {
      for await content in activity.contentUpdates {
        note("live: content received", ["activity": Self.short(activity), "content": Self.short(content.state)])
        fetchPictures(of: activity)
      }
    }
    Task {
      for await state in activity.activityStateUpdates {
        note("live: state changed", ["activity": Self.short(activity), "state": "\(state)"])
        guard state == .ended || state == .dismissed else { continue }
        updateTokens[activity.id] = nil
        ended(activity)
        return
      }
    }
  }

  private func took(updateToken data: Data, of activity: Live) {
    guard updateTokens[activity.id] != data else { return }
    updateTokens[activity.id] = data
    note("live: update token received", ["activity": Self.short(activity), "bytes": data.count])
    send(updateToken: data, of: activity)
  }

  private func send(updateToken data: Data, of activity: Live) {
    guard let session = session(of: activity) else {
      return note("live: no registration for this activity", ["activity": Self.short(activity)])
    }
    let id = LiveActivityId.of(sealedAttributes: activity.attributes.e)
    send(.updateToken(activity: id, token: WidgetPushToken.hex(data)), session: session, about: ["activity": Self.short(activity)])
  }

  private func ended(_ activity: Live) {
    guard let session = session(of: activity) else { return }
    let id = LiveActivityId.of(sealedAttributes: activity.attributes.e)
    send(.ended(activity: id), session: session, about: ["activity": Self.short(activity)])
  }

  // MARK: Relay

  private func send(_ report: LiveReport, session: LiveRelaySession, about: [String: Any]) {
    if ledger.holds(report, session: session) {
      return note("live: relay already holds it", about.merging(["what": report.name]) { $1 })
    }
    let release = holdBackgroundTime(report.name)
    Task {
      let began = Date()
      let answer = await reporter.send(report, session: session) { attempt, answer in
        self.note("live: told the relay", about.merging(["what": report.name, "try": attempt, "answer": answer.name]) { $1 })
      }
      if answer == .sent { ledger.remember(report, session: session) }
      note(
        "live: relay done",
        about.merging(["what": report.name, "answer": answer.name, "ms": Int(Date().timeIntervalSince(began) * 1000)]) { $1 })
      release()
    }
  }

  /// Keeps a background launch alive for the exchange; given back when it is over or iOS asks.
  private func holdBackgroundTime(_ name: String) -> () -> Void {
    var task = UIBackgroundTaskIdentifier.invalid
    let end = {
      guard task != .invalid else { return }
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    task = UIApplication.shared.beginBackgroundTask(withName: "live-\(name)") { [weak self] in
      self?.note("live: background time ran out", ["what": name])
      end()
    }
    return end
  }

  private func sessions() -> [(slot: PushSlot, session: LiveRelaySession)] {
    guard let config = try? PushKitConfig.load() else { return [] }
    let store = LiveRelaySessionStore(config: config, store: KeychainSecretStore(accessGroup: nil))
    return PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slots()
      .compactMap { slot in ((try? store.read(slot)) ?? nil).map { (slot, $0) } }
  }

  private func slot(of activity: Live) -> PushSlot? {
    guard let config = try? PushKitConfig.load() else { return nil }
    return PushKeyIndex(config: config, store: KeychainSecretStore(config: config)).slot(forFingerprint: activity.attributes.f)
  }

  private func session(of activity: Live) -> LiveRelaySession? {
    guard let slot = slot(of: activity) else { return nil }
    return sessions().first { $0.slot == slot }?.session
  }

  // MARK: Pictures

  /// Stores the pictures the content names, then draws the card again: an activity only reads what is already there.
  private func fetchPictures(of activity: Live) {
    guard let config = try? PushKitConfig.load(), let store = BucketImageStore(config: config), let slot = slot(of: activity) else { return }
    let content = activity.content
    let card = LiveCard.open(sealed: content.state.e, fingerprint: content.state.f, resolver: PushKeyResolver(config: config))
    guard case .document(let document) = card else {
      return note("live: content not opened by the app", ["activity": Self.short(activity), "outcome": card.outcome])
    }
    let wanted = Set(document.items.compactMap(\.imageId)).filter { store.url(for: $0) == nil }
    guard !document.hideNames, !wanted.isEmpty else { return }
    let release = holdBackgroundTime("picture")
    Task {
      var stored = 0
      for id in wanted {
        let outcome = await BucketImageFetch.ensure(
          id: id, store: store, credentials: ApiCredentials.stored(config: config, slot: slot), http: URLSessionHTTP(), log: log)
        if outcome == .fetched { stored += 1 }
      }
      note("live: pictures stored", ["activity": Self.short(activity), "wanted": wanted.count, "stored": stored])
      // Only over the content the pictures were for: a push that arrived meanwhile is newer and draws itself.
      if stored > 0, activity.content.state == content.state { await activity.update(content) }
      release()
    }
  }

  // MARK: Log

  private static var appState: String {
    switch UIApplication.shared.applicationState {
    case .active: return "active"
    case .inactive: return "inactive"
    case .background: return "background"
    @unknown default: return "unknown"
    }
  }

  /// Enough of a digest to follow one activity or one content through the log.
  private static func short(_ activity: Live) -> String { short(activity.attributes.e) }
  private static func short(_ content: LiveSealed) -> String { short(content.e) }
  private static func short(_ sealed: String) -> String { String(LiveActivityId.of(sealedAttributes: sealed).prefix(8)) }

  private func note(_ message: String, _ metadata: [String: Any]) {
    let common: [String: Any] = ["app": Self.appState, "sinceLaunchMs": Int(Date().timeIntervalSince(launchedAt) * 1000)]
    log.info(message, common.merging(metadata) { $1 })
    // A background launch may be suspended at any moment.
    log.flush()
  }
}
