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

/// Listen to one camera: an `AVPlayer` on the session's HLS audio, started by the viewer's tap. Half duplex with the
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
  private var player: AVPlayer?
  private var playingURL: URL?
  /// The URL whose session activation is in flight; a stop or a restart clears it so a late answer is dropped.
  private var pendingURL: URL?
  private var statusObservation: NSKeyValueObservation?
  private var keepalive: Task<Void, Never>?
  private var playingSid: String?
  private var failingSince: Date?
  private var interruption: NSObjectProtocol?
  /// How long the keepalive may fail to reach the hub before listening gives up: the hub drops audio ~15 s after the
  /// last gated call anyway.
  private static let unreachableLimit: TimeInterval = 15

  init(deviceId: Int) { self.deviceId = deviceId }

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
    guard audio.url != playingURL, audio.url != pendingURL else { return }
    start(audio)
  }

  func sceneEnded() {
    wanted = false
    stopPlayer(reason: "scene ended")
  }

  private func start(_ audio: WatchLiveAudio) {
    stopPlayer(reason: "restart")
    // watchOS gives a route only to a long-form audio session that is activated asynchronously: a plain `setActive`
    // succeeds without one. The player starts once the activation answered.
    let session = AVAudioSession.sharedInstance()
    do {
      try session.setCategory(.playback, mode: .default, policy: .longFormAudio, options: [])
    } catch {
      fail("session category \(String(describing: error))")
      return
    }
    let device = deviceId
    let url = audio.url
    session.activate(options: []) { [weak self] success, error in
      Task { @MainActor in
        guard let self else { return }
        // The viewer may have stopped, or the stream moved on, while the system was activating.
        guard self.wanted, self.player == nil, self.pendingURL == url else { return }
        self.pendingURL = nil
        guard success else {
          self.log.error("device \(device, privacy: .public) listen activation failed route \(Self.route(), privacy: .public): \(String(describing: error), privacy: .public)")
          self.fail("activation \(error.map { String(describing: $0) } ?? "refused")")
          return
        }
        self.play(audio)
      }
    }
    pendingURL = url
  }

  /// The player, once the session is active.
  private func play(_ audio: WatchLiveAudio) {
    let item = AVPlayerItem(url: audio.url)
    let player = AVPlayer(playerItem: item)
    statusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
      guard item.status == .failed else { return }
      let reason = (item.error as NSError?).map { "\($0.domain) \($0.code)" } ?? "unknown"
      Task { @MainActor in self?.fail("item \(reason)") }
    }
    self.player = player
    playingURL = audio.url
    playingSid = audio.sid
    failingSince = nil
    observeInterruptions()
    player.play()
    let route = Self.route()
    noRoute = route == "none"
    log.notice("device \(self.deviceId, privacy: .public) listen start route \(route, privacy: .public) \(WatchHubWire.redactedAudio(audio.url), privacy: .public)")
    startKeepalive(audio)
  }

  private func stopPlayer(reason: String) {
    keepalive?.cancel()
    keepalive = nil
    statusObservation = nil
    if let interruption { NotificationCenter.default.removeObserver(interruption) }
    interruption = nil
    playingSid = nil
    if pendingURL != nil {
      // Stopped while the system was still activating: release the session the late answer will no longer use.
      pendingURL = nil
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
    guard let player else { return }
    player.pause()
    player.replaceCurrentItem(with: nil)
    self.player = nil
    playingURL = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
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
    keepalive = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: period)
        if Task.isCancelled { return }
        let result = await WatchHub.shared.authorized { base, token in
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
    guard let player else { return }
    switch type {
    case .began:
      log.notice("device \(self.deviceId, privacy: .public) listen interrupted")
    case .ended:
      let resume = options?.contains(.shouldResume) == true && wanted
      log.notice("device \(self.deviceId, privacy: .public) listen interruption ended resume \(resume, privacy: .public)")
      guard resume else { return }
      try? AVAudioSession.sharedInstance().setActive(true)
      player.play()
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
