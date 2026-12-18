import AVFoundation
import Foundation
import SwiftUI
import os

enum AudioDebugSource: CaseIterable {
  case tone, camera
  var label: WatchAudioDebugText.Label { self == .tone ? .sourceTone : .sourceCamera }
}

enum AudioDebugPlayer: CaseIterable {
  case avPlayer, engine
  var label: WatchAudioDebugText.Label { self == .avPlayer ? .playerAVPlayer : .playerEngine }
}

/// The session combinations that decide where watchOS sends audio: `.playback` long-form routes to Bluetooth only, the
/// default policy and the other categories are tried to see which reach the built-in speaker.
enum AudioDebugSession: CaseIterable {
  case playbackLongForm, playbackDefault, playAndRecord, ambient

  var label: WatchAudioDebugText.Label {
    switch self {
    case .playbackLongForm: return .sessionLongForm
    case .playbackDefault: return .sessionPlayback
    case .playAndRecord: return .sessionPlayAndRecord
    case .ambient: return .sessionAmbient
    }
  }

  var logName: String {
    switch self {
    case .playbackLongForm: return "playback/longForm"
    case .playbackDefault: return "playback/default"
    case .playAndRecord: return "playAndRecord"
    case .ambient: return "ambient"
    }
  }

  /// Applies the category and activates. Long-form needs the system's `activate` (it may ask for a route).
  func activate() async throws {
    let session = AVAudioSession.sharedInstance()
    switch self {
    case .playbackLongForm:
      try session.setCategory(.playback, mode: .default, policy: .longFormAudio, options: [])
      try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
        session.activate(options: []) { ok, error in
          if let error { continuation.resume(throwing: error) } else if ok { continuation.resume() } else { continuation.resume(throwing: AudioDebugFailure.refused) }
        }
      }
    case .playbackDefault:
      try session.setCategory(.playback, mode: .default, policy: .default, options: [])
      try session.setActive(true)
    case .playAndRecord:
      try session.setCategory(.playAndRecord, mode: .default, options: [])
      try session.setActive(true)
    case .ambient:
      try session.setCategory(.ambient, mode: .default, options: [])
      try session.setActive(true)
    }
  }
}

enum AudioDebugFailure: Error { case refused, noCamera, noAudio, session(String) }

/// One playback attempt of the audio debug page: a source, a player and a session picked independently, a live status.
/// Every attempt and failure is a `log.notice` / `log.error` line (no URL, no token).
@MainActor
final class AudioDebugModel: ObservableObject {
  private let log = Logger(subsystem: "watchprobe", category: "audiodebug")
  private static let holder = "audio-debug"
  @Published var source = AudioDebugSource.tone
  @Published var player = AudioDebugPlayer.engine
  @Published var session = AudioDebugSession.playAndRecord
  @Published private(set) var playing = false
  @Published private(set) var route = ""
  @Published private(set) var category = ""
  @Published private(set) var policy = ""
  @Published private(set) var state = WatchAudioDebugText.Label.stateIdle
  @Published private(set) var received = ""
  @Published private(set) var lastError: String?
  let camera = ProbeConfigStore.load()?.camera

  private var avPlayer: AVPlayer?
  private var toneFile: URL?
  private let toneEngine = AVAudioEngine()
  private let toneNode = AVAudioPlayerNode()
  private var toneRunning = false
  private var livePlayer: WatchLiveAudioPlayer?
  private var liveSid: String?
  private var keepalive: Task<Void, Never>?
  private var ticker: Task<Void, Never>?
  private var routeObserver: NSObjectProtocol?
  private var toneFrames = 0

  func toggle() {
    if playing { stop(reason: "viewer") } else { Task { await play() } }
  }

  func stop(reason: String) {
    guard playing || state != .stateIdle else { return }
    keepalive?.cancel()
    keepalive = nil
    ticker?.cancel()
    ticker = nil
    if let routeObserver { NotificationCenter.default.removeObserver(routeObserver) }
    routeObserver = nil
    avPlayer?.pause()
    avPlayer = nil
    if toneRunning {
      toneNode.stop()
      toneEngine.stop()
      toneRunning = false
    }
    livePlayer?.stop()
    livePlayer = nil
    if let sid = liveSid, let device = camera {
      liveSid = nil
      Task {
        _ = await WatchHub.shared.authorized { base, token in
          WatchHubWire.liveCloseRequest(hub: base, token: token, cameraId: device, sid: sid)
        }
      }
    }
    LiveAudioSession.release(Self.holder)
    playing = false
    state = .stateIdle
    log.notice("audio debug stopped: \(reason, privacy: .public)")
  }

  private func play() async {
    let attempt = "\(source) \(player) \(session.logName)"
    log.notice("audio debug play \(attempt, privacy: .public)")
    lastError = nil
    received = ""
    // The test sets its own category: never under a live view that holds the shared session.
    guard LiveAudioSession.canAdopt(Self.holder) else {
      log.notice("audio debug refused: a live view holds the audio session")
      lastError = WatchAudioDebugText.text(.liveViewOpen)
      state = .stateFailed
      return
    }
    state = .statePreparing
    playing = true
    do {
      do {
        try await session.activate()
        // The page picked its own category above; the shared session only keeps the books so the deactivation is its.
        // A live view that opened during the activation wins: the test does not run under it.
        guard LiveAudioSession.adopt(Self.holder) else {
          throw AudioDebugFailure.session(WatchAudioDebugText.text(.liveViewOpen))
        }
      } catch let failure as AudioDebugFailure {
        throw failure
      } catch {
        throw AudioDebugFailure.session(Self.describe(error))
      }
      switch (source, player) {
      case (.tone, .avPlayer): try startToneFile()
      case (.tone, .engine): try startToneEngine()
      case (.camera, .avPlayer): try await startCamera { url in self.avPlayer = AVPlayer(url: url); self.avPlayer?.play() }
      case (.camera, .engine):
        try await startCamera { url in
          let live = WatchLiveAudioPlayer(deviceId: self.camera ?? 0, playlist: url) { reason in
            Task { @MainActor in self.fail(reason) }
          }
          live.start { _ in }
          self.livePlayer = live
        }
      }
    } catch {
      fail(Self.describe(error))
      return
    }
    observeRoute()
    startTicker()
    refresh()
  }

  private func fail(_ reason: String) {
    log.error("audio debug failed route \(self.route, privacy: .public): \(reason, privacy: .public)")
    lastError = ProbeText.scrub(reason)
    stop(reason: "failed")
    state = .stateFailed
    refresh()
  }

  private static func describe(_ error: Error) -> String {
    if let failure = error as? AudioDebugFailure {
      switch failure {
      case .refused: return "activation refused"
      case .noCamera: return "no camera"
      case .noAudio: return "the session has no audio"
      case .session(let text): return "session \(text)"
      }
    }
    return ProbeText.describe(error)
  }

  // MARK: Sources

  private func startToneFile() throws {
    let url = try toneFile ?? Self.writeToneFile()
    toneFile = url
    let item = AVPlayerItem(url: url)
    let avPlayer = AVPlayer(playerItem: item)
    avPlayer.actionAtItemEnd = .none
    NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { _ in
      item.seek(to: .zero, completionHandler: nil)
    }
    self.avPlayer = avPlayer
    avPlayer.play()
  }

  private func startToneEngine() throws {
    let format = AVAudioFormat(standardFormatWithSampleRate: 16_000, channels: 1)!
    let frames = AVAudioFrameCount(16_000)
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames), let samples = buffer.floatChannelData?[0] else {
      throw AudioDebugFailure.session("no tone buffer")
    }
    buffer.frameLength = frames
    for index in 0..<Int(frames) { samples[index] = 0.4 * sinf(Float(index) * 2 * .pi * 440 / 16_000) }
    toneEngine.attach(toneNode)
    toneEngine.connect(toneNode, to: toneEngine.mainMixerNode, format: format)
    try toneEngine.start()
    toneNode.scheduleBuffer(buffer, at: nil, options: .loops)
    toneNode.play()
    toneRunning = true
    toneFrames = Int(frames)
  }

  /// Opens a hub live session of the probe's camera, hands the audio URL to `begin`, keeps the session alive.
  private func startCamera(_ begin: (URL) -> Void) async throws {
    guard let device = camera else { throw AudioDebugFailure.noCamera }
    let answeredBy = HubBaseBox()
    let result = await WatchHub.shared.authorized { base, token in
      answeredBy.url = base
      return WatchHubWire.liveSessionRequest(
        hub: base, token: token, cameraId: device, width: WatchLiveWire.pictureWidth, fps: 1, intent: .glance)
    }
    guard case .response(let data, let http) = result else {
      throw AudioDebugFailure.session({ if case .unpaired = result { return "watch unpaired" } else { return "hub unreachable" } }())
    }
    guard (200..<300).contains(http.statusCode), let opened = WatchHubWire.decodeLiveSession(data) else {
      throw AudioDebugFailure.session("live session status \(http.statusCode)")
    }
    liveSid = opened.sid
    guard let audio = WatchLiveAudio(session: opened, hub: answeredBy.url) else { throw AudioDebugFailure.noAudio }
    begin(audio.url)
    let sid = opened.sid
    let period = UInt64(min(max(opened.keepaliveMs / 2, 3000), 10_000)) * 1_000_000
    keepalive = Task {
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: period)
        if Task.isCancelled { return }
        _ = await WatchHub.shared.authorized { base, token in
          WatchHubWire.liveKeepaliveRequest(hub: base, token: token, cameraId: device, sid: sid)
        }
      }
    }
  }

  /// 2 s of a 440 Hz tone as 16-bit mono PCM WAV, an invented signal.
  private static func writeToneFile() throws -> URL {
    let rate = 16_000
    let count = rate * 2
    var pcm = Data(capacity: count * 2)
    for index in 0..<count {
      let sample = Int16(0.4 * 32_767 * sinf(Float(index) * 2 * .pi * 440 / Float(rate)))
      withUnsafeBytes(of: sample.littleEndian) { pcm.append(contentsOf: $0) }
    }
    func le32(_ value: Int) -> Data { withUnsafeBytes(of: UInt32(value).littleEndian) { Data($0) } }
    func le16(_ value: Int) -> Data { withUnsafeBytes(of: UInt16(value).littleEndian) { Data($0) } }
    var wav = Data("RIFF".utf8) + le32(36 + pcm.count) + Data("WAVEfmt ".utf8) + le32(16) + le16(1) + le16(1)
    wav += le32(rate) + le32(rate * 2) + le16(2) + le16(16) + Data("data".utf8) + le32(pcm.count) + pcm
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("audio-debug-tone.wav")
    try wav.write(to: url, options: .atomic)
    return url
  }

  // MARK: Status

  private func observeRoute() {
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { [weak self] _ in
      Task { @MainActor in
        guard let self else { return }
        self.refresh()
        self.log.notice("audio debug route \(self.route, privacy: .public)")
      }
    }
  }

  private func startTicker() {
    ticker = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        self?.refresh()
      }
    }
  }

  private func refresh() {
    let audio = AVAudioSession.sharedInstance()
    route = audio.currentRoute.outputs.map { "\($0.portName) (\($0.portType.rawValue))" }.joined(separator: ", ")
    category = "\(audio.category.rawValue.replacingOccurrences(of: "AVAudioSessionCategory", with: "")) / \(audio.mode.rawValue.replacingOccurrences(of: "AVAudioSessionMode", with: ""))"
    policy = Self.policyName(audio.routeSharingPolicy)
    guard playing else { return }
    if let live = livePlayer {
      let counters = live.counters
      received = "\(counters.segments) seg, \(counters.bytes) B, \(counters.frames) fr"
      state = live.isPlaying ? .statePlaying : (counters.segments == 0 ? .statePreparing : .stateWaiting)
    } else if let avPlayer {
      let bytes = avPlayer.currentItem?.accessLog()?.events.reduce(0) { $0 + Int(max($1.numberOfBytesTransferred, 0)) } ?? 0
      received = "\(bytes) B"
      if let error = avPlayer.currentItem?.error {
        lastError = ProbeText.describe(error)
        state = .stateFailed
      } else {
        switch avPlayer.timeControlStatus {
        case .playing: state = .statePlaying
        case .waitingToPlayAtSpecifiedRate: state = .stateWaiting
        default: state = .statePaused
        }
      }
    } else if toneRunning {
      received = "\(toneFrames) fr looped"
      state = toneNode.isPlaying ? .statePlaying : .statePaused
    }
  }

  private static func policyName(_ policy: AVAudioSession.RouteSharingPolicy) -> String {
    switch policy {
    case .default: return "default"
    case .longFormAudio: return "longForm"
    case .longFormVideo: return "longFormVideo"
    case .independent: return "independent"
    @unknown default: return "?"
    }
  }
}
