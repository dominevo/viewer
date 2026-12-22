import AVFoundation
import Foundation
import SwiftUI
import os

/// The audio of one open live session, resolved against the hub that answered. The URL carries a credential in its
/// path: it is held in memory only and logged through `WatchHubWire.redactedAudio`.
struct WatchLiveAudio: Equatable {
  let url: URL
  let sid: String
  let keepaliveMs: Int

  init?(session: WatchLiveSession, hub: URL?) {
    guard let raw = session.audioURL, let hub, let url = WatchHubWire.audioURL(raw, hub: hub) else { return nil }
    self.url = url
    sid = session.sid
    keepaliveMs = session.keepaliveMs
  }
}

/// Listen to one camera: a `WatchLiveAudioPlayer` on the session's HLS audio, started by the viewer's tap. Half duplex with the
/// talk button (muted while talking, resumed after), stopped with the session. Audio fetches do not extend the hub
/// session, so while it plays a `PATCH` keepalive runs next to the frame poll. Logs carry the device id, the route and
/// a status; never the URL or a token.
@MainActor
final class WatchListenModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "listen")
  let deviceId: Int
  /// The viewer's choice; survives a mute for talk and a session reopen, not the end of the session.
  @Published private(set) var wanted = false
  @Published private(set) var failed = false
  @Published private(set) var noRoute = false
  private var player: WatchLiveAudioPlayer?
  private var playingURL: URL?
  private var playingAudio: WatchLiveAudio?
  private let holder: String
  private var keepalive: Task<Void, Never>?
  private var playingSid: String?
  private var failingSince: Date?
  private var interruption: NSObjectProtocol?
  /// How long the keepalive may fail to reach the hub before listening gives up: the hub drops audio ~15 s after the
  /// last gated call anyway.
  private static let unreachableLimit: TimeInterval = 15

  let hub: WatchHubTarget

  init(deviceId: Int, hub: WatchHubTarget = .active) {
    self.deviceId = deviceId
    self.hub = hub
    holder = LiveAudioSession.token("listen", deviceId: deviceId)
  }

  /// A model dropped without `sceneEnded` (its screen was replaced) must not keep the session or the engine.
  deinit {
    player?.stop()
    LiveAudioSession.release(holder)
  }

  var listening: Bool { wanted && player != nil }

  var notice: String? {
    if noRoute { return WatchListenText.text(.noRoute) }
    return failed ? WatchListenText.text(.unavailable) : nil
  }

  func toggle(audio: WatchLiveAudio?, talking: Bool) {
    wanted.toggle()
    failed = false
    noRoute = false
    if !wanted { log.notice("device \(self.deviceId, privacy: .public) listen stop: viewer") }
    sync(audio: audio, phase: nil, talking: talking)
  }

  /// Reconciles the player with what the screen now says. `phase` nil leaves the viewer's choice alone; a phase with
  /// no session in it ends the choice.
  func sync(audio: WatchLiveAudio?, phase: WatchLivePhase?, talking: Bool) {
    switch phase {
    case .notStarted, .failed, .notPaired, .capped:
      wanted = false
    default: break
    }
    guard wanted, !talking, !failed, let audio else {
      stopPlayer(reason: wanted ? (talking ? "muted for talk" : "no session") : "off")
      return
    }
    guard audio.url != playingURL else { return }
    start(audio)
  }

  func sceneEnded() {
    wanted = false
    stopPlayer(reason: "scene ended")
  }

  private func start(_ audio: WatchLiveAudio) {
    stopPlayer(reason: "restart")
    // AVPlayer on watchOS sends network audio to Bluetooth only (the built-in speaker is never offered), so the live
    // audio was silent on a bare wrist whatever the category. The player here decodes the segments itself and plays
    // them through AVAudioEngine on the speaker. The session is the live view's one `.playAndRecord` session, shared
    // with push-to-talk and kept active across mutes (`LiveAudioSession`).
    do {
      try LiveAudioSession.acquire(holder)
    } catch {
      fail("session \(String(describing: error))")
      return
    }
    play(audio)
  }

  /// The player, once the session is active.
  private func play(_ audio: WatchLiveAudio) {
    let device = deviceId
    let player = WatchLiveAudioPlayer(deviceId: device, playlist: audio.url) { [weak self] reason in
      Task { @MainActor in self?.fail(reason) }
    }
    player.start { segments in
      // Confirms on the wrist that segments were received, decoded and queued (the device check).
      Task { @MainActor [weak self] in
        self?.log.notice("device \(device, privacy: .public) listen ready segments \(segments, privacy: .public) route \(Self.route(), privacy: .public)")
      }
    }
    self.player = player
    playingURL = audio.url
    playingSid = audio.sid
    playingAudio = audio
    failingSince = nil
    observeInterruptions()
    let route = Self.route()
    noRoute = route == "none"
    log.notice("device \(self.deviceId, privacy: .public) listen start route \(route, privacy: .public) \(WatchHubWire.redactedAudio(audio.url), privacy: .public)")
    startKeepalive(audio)
  }

  private func stopPlayer(reason: String) {
    keepalive?.cancel()
    keepalive = nil
    if let interruption { NotificationCenter.default.removeObserver(interruption) }
    interruption = nil
    playingSid = nil
    playingAudio = nil
    // The session stays while the viewer still wants the audio (a mute for talk, a reopen): only the player goes.
    if !wanted { LiveAudioSession.release(holder) }
    guard let player else { return }
    player.stop()
    self.player = nil
    playingURL = nil
    log.notice("device \(self.deviceId, privacy: .public) listen stopped: \(reason, privacy: .public)")
  }

  private func fail(_ reason: String) {
    log.error("device \(self.deviceId, privacy: .public) listen failed route \(Self.route(), privacy: .public): \(reason, privacy: .public)")
    failed = true
    wanted = false
    stopPlayer(reason: "failed")
  }

  private func startKeepalive(_ audio: WatchLiveAudio) {
    let device = deviceId
    let sid = audio.sid
    let period = UInt64(min(max(audio.keepaliveMs / 2, 3000), 10_000)) * 1_000_000
    let hub = hub
    keepalive = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: period)
        if Task.isCancelled { return }
        let result = await WatchHub.shared.authorized(hub: hub) { base, token in
          WatchHubWire.liveKeepaliveRequest(hub: base, token: token, cameraId: device, sid: sid)
        }
        guard let self, await self.keepaliveAnswered(sid: sid, result: result) else { return }
      }
    }
  }

  /// False ends the keepalive. An answer that arrives after the player stopped, or for another session, is ignored.
  private func keepaliveAnswered(sid: String, result: WatchHubResult) -> Bool {
    guard !Task.isCancelled, player != nil, playingSid == sid else { return false }
    switch result {
    case .unpaired:
      log.notice("device \(self.deviceId, privacy: .public) listen stopping: watch unpaired")
      wanted = false
      stopPlayer(reason: "unpaired")
      return false
    case .unreachable, .oversize:
      let since = failingSince ?? Date()
      failingSince = since
      guard Date().timeIntervalSince(since) >= Self.unreachableLimit else { return true }
      fail("keepalive unreachable")
      return false
    case .response(_, let http):
      if (200..<300).contains(http.statusCode) {
        failingSince = nil
        return true
      }
      guard [401, 403, 404, 410].contains(http.statusCode) else { return true }
      fail("keepalive status \(http.statusCode)")
      return false
    }
  }

  /// A call or an alarm pauses the player; when the system says it may resume and the viewer still wants the audio, it does.
  private func observeInterruptions() {
    interruption = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
    ) { [weak self] note in
      let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
      let options = (note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(AVAudioSession.InterruptionOptions.init)
      Task { @MainActor in self?.interrupted(type, options) }
    }
  }

  private func interrupted(_ type: AVAudioSession.InterruptionType?, _ options: AVAudioSession.InterruptionOptions?) {
    guard player != nil, let audio = playingAudio else { return }
    switch type {
    case .began:
      log.notice("device \(self.deviceId, privacy: .public) listen interrupted")
    case .ended:
      let resume = options?.contains(.shouldResume) == true && wanted
      log.notice("device \(self.deviceId, privacy: .public) listen interruption ended resume \(resume, privacy: .public)")
      guard resume else { return }
      // The system stopped the engine: a fresh player at the live edge.
      stopPlayer(reason: "interruption")
      start(audio)
    default: break
    }
  }

  /// What the audio would come out of: speaker, bluetooth, or none. The open question of listening on a watch.
  private static func route() -> String {
    let ports = AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portType)
    if ports.isEmpty { return "none" }
    return ports.map { port -> String in
      switch port {
      case .builtInSpeaker: return "speaker"
      case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: return "bluetooth"
      default: return port.rawValue
      }
    }.joined(separator: "+")
  }
}
