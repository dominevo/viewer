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
  private var statusObservation: NSKeyValueObservation?
  private var keepalive: Task<Void, Never>?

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
    case .notStarted, .failed, .notPaired:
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
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playback, mode: .default, options: [])
      try session.setActive(true)
    } catch {
      fail("session \(String(describing: error))")
      return
    }
    let item = AVPlayerItem(url: audio.url)
    let player = AVPlayer(playerItem: item)
    statusObservation = item.observe(\.status, options: [.new]) { [weak self] item, _ in
      guard item.status == .failed else { return }
      let reason = (item.error as NSError?).map { "\($0.domain) \($0.code)" } ?? "unknown"
      Task { @MainActor in self?.fail("item \(reason)") }
    }
    self.player = player
    playingURL = audio.url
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
        if case .response(_, let http) = result, !(200..<300).contains(http.statusCode) {
          await self?.keepaliveRefused(status: http.statusCode)
          return
        }
      }
    }
  }

  private func keepaliveRefused(status: Int) {
    guard status == 404 || status == 410 || status == 401 || status == 403 else { return }
    fail("keepalive status \(status)")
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
