import AVFoundation
import UIKit

/// One low-latency HLS open on the media stage (planning#1359): the session call, the platform player, the bounded
/// wait for a first picture and the keepalive. `LiveHlsAttempt` decides; this class only does what it is told, so a
/// failure falls back once and every session it was given is closed.
///
/// The player starts muted, like the live page; the stage has put the audio session in a mixing category before
/// this is started, so the muted start interrupts nobody. Its layer has no background, so the still stays visible
/// until the first picture. Main thread only; nothing here logs a URL, a host or a token.
final class LiveHlsPlayer {
  private let target: LiveHls.Target
  let intent: LiveHls.Intent
  private let transport: LiveGrant.Transport
  private weak var stage: UIView?
  private let mark: (String, [String: String]) -> Void
  private let log: (LiveHls.LogLine) -> Void
  private let onPicture: () -> Void
  private let onFallBack: (String) -> Void

  private var attempt = LiveHlsAttempt()
  private var sid: String?
  private var player: AVPlayer?
  private var playerLayer: AVPlayerLayer?
  private var observations: [NSKeyValueObservation] = []
  private var failureObserver: NSObjectProtocol?
  private var playlistTask: Task<Void, Never>?
  private var keepaliveTimer: Timer?
  private var deadline: DispatchWorkItem?
  private var stall: DispatchWorkItem?
  private var steady: DispatchWorkItem?
  private var interruptionObserver: NSObjectProtocol?

  var isMuted: Bool { player?.isMuted ?? true }

  /// `mark` writes a line of the open timeline; `onPicture` is the first picture; `onFallBack` is told the reason
  /// AFTER the player is gone and its session closed, so what replaces it is the only thing decoding.
  init(
    target: LiveHls.Target, intent: LiveHls.Intent, stage: UIView, transport: LiveGrant.Transport = URLSessionLiveGrantTransport(),
    mark: @escaping (String, [String: String]) -> Void, log: @escaping (LiveHls.LogLine) -> Void, onPicture: @escaping () -> Void,
    onFallBack: @escaping (String) -> Void
  ) {
    self.target = target
    self.intent = intent
    self.stage = stage
    self.transport = transport
    self.mark = mark
    self.log = log
    self.onPicture = onPicture
    self.onFallBack = onFallBack
  }

  deinit { releasePlayer() }

  func start() {
    let item = DispatchWorkItem { [weak self] in self?.handle(.deadline) }
    deadline = item
    DispatchQueue.main.asyncAfter(deadline: .now() + LiveHls.firstPictureTimeout, execute: item)
    handle(.start)
  }

  /// The pane went away: the keepalive stops and the session is closed. No fallback follows.
  func stop() {
    handle(.closed)
    releasePlayer()
  }

  func setMuted(_ muted: Bool) { player?.isMuted = muted }

  /// The player's state as the attempt reads it. Told on every change, which arrives when the player learns of it:
  /// a pause the system caused is seen here even when it lands after the call that caused it returned.
  private func reportPlayback() {
    guard let player else { return }
    switch player.timeControlStatus {
    case .playing: handle(.playback(.playing))
    case .paused: handle(.playback(.paused))
    case .waitingToPlayAtSpecifiedRate: handle(.playback(.waiting))
    @unknown default: break
    }
  }

  func layout(_ bounds: CGRect) { playerLayer?.frame = bounds }

  private func handle(_ event: LiveHlsAttempt.Event) {
    for effect in attempt.handle(event) { perform(effect) }
  }

  private func perform(_ effect: LiveHlsAttempt.Effect) {
    switch effect {
    case .mark(let step, let detail): mark(step, detail)
    case .open: open()
    case .play(let url): play(url)
    case .keepalive(let interval):
      deadline?.cancel()
      deadline = nil
      startKeepalive(every: interval)
      onPicture()
      // Changes are only reported from now on: a player already waiting at its first picture is bounded too.
      reportPlayback()
    case .stopKeepalive:
      keepaliveTimer?.invalidate()
      keepaliveTimer = nil
    case .close(let sid): close(sid)
    case .releasePlayer: releasePlayer()
    case .resume: player?.play()
    case .armStall(let seconds):
      stall?.cancel()
      let item = DispatchWorkItem { [weak self] in self?.handle(.stallDeadline) }
      stall = item
      DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
    case .disarmStall:
      stall?.cancel()
      stall = nil
    case .armSteady(let seconds):
      steady?.cancel()
      let item = DispatchWorkItem { [weak self] in self?.handle(.steady) }
      steady = item
      DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: item)
    case .disarmSteady:
      steady?.cancel()
      steady = nil
    case .fallBack(let reason):
      log(LiveHls.fallBackLine(reason: reason, intent: intent, deviceId: target.deviceID))
      onFallBack(reason)
    }
  }

  private func open() {
    guard let request = target.openRequest(intent: intent) else { return handle(.refused(LiveHls.badHubAddress)) }
    // Held strongly until the hub answers: a session that opens after the pane closed must still be closed.
    transport.get(request) { response in
      DispatchQueue.main.async {
        switch LiveHls.opened(response, target: self.target) {
        case .opened(let session):
          self.sid = session.sid
          self.handle(.opened(session))
        case .refused(let reason): self.handle(.refused(reason))
        }
      }
    }
  }

  private func play(_ url: URL) {
    guard let stage else { return handle(.closed) }
    let asset = AVURLAsset(url: url)
    let item = AVPlayerItem(asset: asset)
    let player = AVPlayer(playerItem: item)
    player.isMuted = true
    player.allowsExternalPlayback = false
    let layer = AVPlayerLayer(player: player)
    layer.videoGravity = .resizeAspect
    layer.frame = stage.bounds
    // Over the still, under the controls the stage adds later.
    stage.layer.addSublayer(layer)
    self.player = player
    playerLayer = layer

    playlistTask = Task { @MainActor [weak self] in
      let playable = try? await asset.load(.isPlayable)
      guard !Task.isCancelled, let self else { return }
      if playable == true { self.handle(.playlist) } else { self.handle(.playerFailed("not-playable")) }
    }
    observations = [
      item.observe(\.status, options: [.new]) { [weak self] item, _ in
        guard item.status == .failed else { return }
        let reason = LiveHlsPlayer.reason(of: item)
        DispatchQueue.main.async { self?.handle(.playerFailed(reason)) }
      },
      item.observe(\.loadedTimeRanges, options: [.new]) { [weak self] item, _ in
        guard !item.loadedTimeRanges.isEmpty else { return }
        DispatchQueue.main.async { self?.handle(.firstPart) }
      },
      layer.observe(\.isReadyForDisplay, options: [.initial, .new]) { [weak self] layer, _ in
        guard layer.isReadyForDisplay else { return }
        DispatchQueue.main.async {
          let size = item.presentationSize
          let known = size.width > 0 && size.height > 0
          self?.handle(.firstPicture(width: known ? Int(size.width) : nil, height: known ? Int(size.height) : nil))
        }
      },
    ]
    observations.append(
      player.observe(\.timeControlStatus, options: [.new]) { [weak self] _, _ in
        DispatchQueue.main.async { self?.reportPlayback() }
      })
    // A call or Siri ended: the pause it left is reported again, so the player is started once it can be.
    interruptionObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
    ) { [weak self] note in
      guard (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.ended.rawValue
      else { return }
      self?.reportPlayback()
    }
    failureObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main
    ) { [weak self] _ in
      self?.handle(.playerFailed(LiveHlsPlayer.reason(of: item)))
    }
    player.play()
  }

  /// The player's error as a log word: its code and the HTTP status behind it, never its text (which names the URL).
  private static func reason(of item: AVPlayerItem) -> String {
    let code = (item.error as NSError?)?.code
    let status = item.errorLog()?.events.last?.errorStatusCode ?? 0
    let word = code.map { "player-\($0)" } ?? "player-failed"
    return status == 0 ? word : "\(word)-http\(status)"
  }

  private func startKeepalive(every interval: TimeInterval) {
    keepaliveTimer?.invalidate()
    keepaliveTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      guard let self, let sid = self.sid, let request = self.target.keepaliveRequest(sid: sid) else { return }
      self.transport.get(request) { [weak self] response in
        DispatchQueue.main.async { self?.handle(.keepalive(LiveHls.keepalive(response))) }
      }
    }
  }

  /// The view closes right before the process is suspended: the DELETE asks for the time to leave. Should it not
  /// make it, the hub ends the session itself once the keepalive has been silent for its window.
  private func close(_ sid: String) {
    guard let request = target.closeRequest(sid: sid) else { return }
    let transport = self.transport
    let log = self.log
    let deviceId = target.deviceID
    ProcessInfo.processInfo.performExpiringActivity(withReason: "live-hls-close") { expired in
      guard !expired else { return }
      let done = DispatchSemaphore(value: 0)
      transport.get(request) { response in
        DispatchQueue.main.async { log(LiveHls.closeLine(status: response.status, deviceId: deviceId)) }
        done.signal()
      }
      _ = done.wait(timeout: .now() + 3)
    }
  }

  private func releasePlayer() {
    deadline?.cancel()
    deadline = nil
    keepaliveTimer?.invalidate()
    keepaliveTimer = nil
    playlistTask?.cancel()
    playlistTask = nil
    observations.forEach { $0.invalidate() }
    observations = []
    if let observer = failureObserver { NotificationCenter.default.removeObserver(observer) }
    failureObserver = nil
    if let observer = interruptionObserver { NotificationCenter.default.removeObserver(observer) }
    interruptionObserver = nil
    stall?.cancel()
    stall = nil
    steady?.cancel()
    steady = nil
    player?.pause()
    player?.replaceCurrentItem(with: nil)
    player = nil
    playerLayer?.removeFromSuperlayer()
    playerLayer = nil
  }
}
