import CoreGraphics
import Foundation
import ImageIO
import SwiftUI
import os

/// One live tile: the JPEG long-poll of the hub's live plane (`WatchHubWire.live*`) with the watch's own credential,
/// driven by `WatchLiveMachine`. Nothing is requested before `start()`, which is the viewer's explicit Live tap (the one
/// request that may wake a battery camera). Logs carry the device id and a status or a phase, never a token or a URL.
@MainActor
final class WatchLiveModel: ObservableObject {
  private let log = Logger(subsystem: "watch", category: "live")
  let deviceId: Int
  @Published private(set) var phase: WatchLivePhase
  @Published private(set) var frame: CGImage?
  @Published private(set) var ageSeconds: Int?
  /// The session's live audio, present while a session that has an audio track is open; nil in between (a zoom reopen).
  @Published private(set) var audio: WatchLiveAudio?
  /// Whether the camera can be talked to, as the last session said; nil until one opened. Kept across a reopen.
  @Published private(set) var sessionTalk: Bool?
  private var machine: WatchLiveMachine
  private var loop: Task<Void, Never>?
  private var ticker: Task<Void, Never>?
  private var sid: String?
  private var seq: Int?
  private var width = WatchLiveWire.pictureWidth
  /// The last thing the hub said about the camera's sleep; survives `stop()` so a returning user still sees the wake page.
  private var knownAsleep: Bool?

  let hub: WatchHubTarget

  init(deviceId: Int, asleep: Bool?, hub: WatchHubTarget = .active) {
    self.deviceId = deviceId
    self.hub = hub
    machine = WatchLiveMachine(asleep: asleep)
    knownAsleep = asleep
    phase = machine.phase
  }

  private static var nowMs: Double { Date().timeIntervalSince1970 * 1000 }

  var notice: String? { WatchLiveText.notice(for: phase, ageSeconds: ageSeconds) }

  /// A tap on the tile. Starts (or restarts) the session when the machine says the tap is a Live tap; returns false
  /// for a tap on a playing picture, which the caller turns into full screen.
  @discardableResult
  func tap() -> Bool {
    guard machine.tap(nowMs: Self.nowMs) else { return false }
    log.notice("device \(self.deviceId, privacy: .public) live tap")
    run(from: .openSession)
    publish()
    return true
  }

  /// The scene went inactive (wrist down) or active again. The machine decides; this only stops or restarts the loop.
  /// `keepSession`: listening is on, its keepalive holds the hub session while no frame is polled.
  func sceneChanged(active: Bool, keepSession: Bool) {
    switch machine.scene(active: active, nowMs: Self.nowMs, keepSession: keepSession) {
    case .none: return
    case .pause(let closeSession):
      loop?.cancel()
      loop = nil
      ticker?.cancel()
      ticker = nil
      if closeSession {
        closeSessionAndForget()
      }
    case .resume(let openSession):
      run(from: openSession ? .openSession : .poll)
    }
    publish()
  }

  /// Listening ended while the live is paused: the session it kept alive is closed (the resume reopens it).
  func listeningEnded() {
    guard machine.sessionNoLongerKept() else { return }
    closeSessionAndForget()
  }

  /// The tile was left or the scene ended: the loop stops, the session is closed (best effort) and the tile goes back
  /// to its poster. Always a full reset: a paused, capped or failed live leaves nothing to resume.
  func stop() {
    teardown()
    machine.reset(asleep: knownAsleep)
    frame = nil
    publish()
  }

  /// A zoom across the 1.5x mark asks the hub for the next ladder rung: the session is reopened at the new width, and
  /// the picture on screen stays until the first new frame.
  func zoomChanged(to zoom: Double) {
    let wanted = WatchLiveWire.width(forZoom: zoom)
    guard wanted != width, machine.phase == .playing || machine.phase == .stalled else { return }
    width = wanted
    closeSession()
    run(from: .openSession)
  }

  private func teardown() {
    loop?.cancel()
    loop = nil
    ticker?.cancel()
    ticker = nil
    closeSession()
    seq = nil
    width = WatchLiveWire.pictureWidth
  }

  /// The live ended by its own bounds (cap or retry window): nothing polls, the session goes, the picture stays.
  private func halt() {
    loop?.cancel()
    loop = nil
    ticker?.cancel()
    ticker = nil
    closeSessionAndForget()
  }

  private func closeSessionAndForget() {
    closeSession()
    seq = nil
  }

  private func closeSession() {
    guard let old = sid else { return }
    sid = nil
    audio = nil
    let device = deviceId
    Task {
      _ = await WatchHub.shared.authorized(hub: hub) { base, token in
        WatchHubWire.liveCloseRequest(hub: base, token: token, cameraId: device, sid: old)
      }
    }
  }

  private func publish() {
    let before = phase
    phase = machine.phase
    switch phase {
    case .notStarted(let asleep): if asleep { knownAsleep = true }
    case .playing: knownAsleep = false
    default: break
    }
    ageSeconds = machine.frameAgeSeconds(nowMs: Self.nowMs)
    if before != phase { log.notice("device \(self.deviceId, privacy: .public) live \(String(describing: self.phase), privacy: .public)") }
  }

  private func run(from first: WatchLiveStep) {
    loop?.cancel()
    ticker?.cancel()
    ticker = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        guard let self, !Task.isCancelled else { return }
        let step = self.machine.tick(nowMs: Self.nowMs)
        self.publish()
        if step == .stop {
          self.halt()
          return
        }
      }
    }
    loop = Task { [weak self] in
      var step = first
      while !Task.isCancelled, let self {
        switch step {
        case .openSession: step = await self.open()
        case .poll: step = await self.poll()
        case .wait(let seconds):
          try? await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000)
          step = self.sid == nil ? .openSession : .poll
        case .stop:
          self.ticker?.cancel()
          self.loop = nil
          self.closeSessionAndForget()
          self.publish()
          return
        }
        if Task.isCancelled { return }
        self.publish()
      }
    }
  }

  private func open() async -> WatchLiveStep {
    let device = deviceId
    let wanted = width
    let answeredBy = HubBaseBox()
    let result = await WatchHub.shared.authorized(hub: hub) { base, token in
      answeredBy.url = base
      return WatchHubWire.liveSessionRequest(
        hub: base, token: token, cameraId: device, width: wanted, fps: WatchLiveWire.pictureFps, intent: .play)
    }
    if Task.isCancelled { return .stop }
    switch result {
    case .unpaired: return machine.handle(.unpaired, nowMs: Self.nowMs)
    case .unreachable, .oversize: return machine.unreachable(nowMs: Self.nowMs)
    case .response(let data, let http):
      if (200..<300).contains(http.statusCode), let opened = WatchHubWire.decodeLiveSession(data) {
        sid = opened.sid
        seq = nil
        audio = WatchLiveAudio(session: opened, hub: answeredBy.url)
        sessionTalk = opened.talk
        return .poll
      }
      log.notice("device \(device, privacy: .public) live session status \(http.statusCode, privacy: .public)")
      return machine.handle(Self.reply(http, nil), nowMs: Self.nowMs)
    }
  }

  private func poll() async -> WatchLiveStep {
    guard let current = sid else { return .openSession }
    let device = deviceId
    let after = seq
    let result = await WatchHub.shared.authorized(hub: hub) { base, token in
      WatchHubWire.liveFrameRequest(hub: base, token: token, cameraId: device, sid: current, after: after)
    }
    if Task.isCancelled { return .stop }
    switch result {
    case .unpaired: return machine.handle(.unpaired, nowMs: Self.nowMs)
    case .unreachable, .oversize: return machine.unreachable(nowMs: Self.nowMs)
    case .response(let data, let http):
      var reply = Self.reply(http, http.value(forHTTPHeaderField: "X-Frame-Seq"))
      if case .frame(let next) = reply {
        if let image = Self.decode(data) {
          frame = image
          seq = next ?? seq
        } else {
          reply = .keepalive
        }
      } else if reply == .reopen {
        sid = nil
        seq = nil
        audio = nil
      }
      if case .frame = reply {} else if reply != .keepalive {
        log.notice("device \(device, privacy: .public) live frame status \(http.statusCode, privacy: .public)")
      }
      return machine.handle(reply, nowMs: Self.nowMs)
    }
  }

  private static func reply(_ http: HTTPURLResponse, _ seq: String?) -> WatchLiveReply {
    WatchLiveWire.reply(
      status: http.statusCode, refusal: http.value(forHTTPHeaderField: "X-Live-Refusal"),
      retryAfter: http.value(forHTTPHeaderField: "Retry-After"), seq: seq)
  }

  nonisolated private static func decode(_ data: Data) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return nil }
    return CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
  }
}

/// The hub address that answered the last call of one `authorized` run.
final class HubBaseBox: @unchecked Sendable {
  var url: URL?
}
