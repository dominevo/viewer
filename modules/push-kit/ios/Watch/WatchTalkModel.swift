import Foundation
import SwiftUI
import os

/// Push-to-talk to one camera: performs the effects `WatchTalkMachine` asks for (the session calls, the microphone,
/// the chunk POSTs) and publishes what the button shows. Logs carry the device id and an outcome, never a token or audio.
@MainActor
final class WatchTalkModel: ObservableObject {
  private let log = Logger(subsystem: "watch", category: "talk")
  let deviceId: Int
  @Published private(set) var phase: WatchTalkPhase = .idle
  @Published private(set) var micDenied = false
  /// Seconds a busy refusal still asks to wait; nil when nothing blocks a new attempt.
  @Published private(set) var retryIn: Int?
  private var machine = WatchTalkMachine()
  private var capture: TalkCapture?
  private var ticker: Task<Void, Never>?

  let hub: WatchHubTarget

  init(deviceId: Int, hub: WatchHubTarget = .active) {
    self.deviceId = deviceId
    self.hub = hub
    holder = LiveAudioSession.token("talk", deviceId: deviceId)
  }

  var buttonEnabled: Bool { machine.buttonEnabled }

  /// The microphone is, or is about to be, in use: listening is muted for the time (half duplex).
  var isActive: Bool {
    switch phase {
    case .opening, .talking, .stopping: return true
    default: return false
    }
  }

  /// The notice under the button: the microphone first, then what the last attempt came to.
  var notice: String? {
    micDenied ? WatchTalkText.text(.micDenied) : WatchTalkText.notice(for: phase, retryIn: retryIn)
  }

  var buttonTitle: String {
    switch phase {
    case .talking: return WatchTalkText.text(.stop)
    case .opening: return WatchTalkText.text(.opening)
    default: return WatchTalkText.text(.talk)
    }
  }

  func toggle() {
    guard machine.buttonEnabled, machine.retryRemainingSeconds(nowMs: Self.nowMs) == nil else { return }
    if case .talking = machine.phase {
      apply(machine.tap(nowMs: Self.nowMs))
      return
    }
    Task {
      guard await MicrophoneAccess.request() else {
        micDenied = true
        log.notice("device \(self.deviceId, privacy: .public) microphone denied")
        return
      }
      micDenied = false
      apply(machine.tap(nowMs: Self.nowMs))
    }
  }

  /// The scene ended or the screen closed: the mic stops and the session is closed.
  func sceneEnded() {
    apply(machine.abort(nil))
    LiveAudioSession.release(holder)
  }

  private let holder: String

  /// A model dropped without `sceneEnded` (its screen was replaced) must not keep the microphone or the session.
  deinit {
    capture?.stop()
    LiveAudioSession.release(holder)
  }

  private static var nowMs: Double { Date().timeIntervalSince1970 * 1000 }

  private func apply(_ effects: [WatchTalkEffect]) {
    for effect in effects { perform(effect) }
    publish()
  }

  private func publish() {
    let before = phase
    phase = machine.phase
    retryIn = machine.retryRemainingSeconds(nowMs: Self.nowMs)
    if before != phase { log.notice("device \(self.deviceId, privacy: .public) talk \(String(describing: self.phase), privacy: .public)") }
    updateTicker()
  }

  private func updateTicker() {
    let active: Bool
    switch phase {
    case .talking, .stopping: active = true
    default: active = retryIn != nil
    }
    guard active else {
      ticker?.cancel()
      ticker = nil
      return
    }
    guard ticker == nil else { return }
    ticker = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 500_000_000)
        guard let self, !Task.isCancelled else { return }
        self.apply(self.machine.tick(nowMs: Self.nowMs))
      }
    }
  }

  private func perform(_ effect: WatchTalkEffect) {
    let device = deviceId
    switch effect {
    case .openSession:
      Task {
        let result = await WatchHub.shared.authorized(hub: hub) { base, token in
          WatchTalkWire.sessionRequest(hub: base, token: token, deviceId: device)
        }
        apply(machine.opened(Self.openOutcome(result), nowMs: Self.nowMs))
      }
    case .startCapture:
      let capture = TalkCapture(
        onBytes: { [weak self] bytes in
          Task { @MainActor in self?.apply(self?.machine.audio(bytes) ?? []) }
        },
        onInterrupted: { [weak self] cause in
          Task { @MainActor in
            guard let self else { return }
            self.log.notice("device \(self.deviceId, privacy: .public) capture ended: \(cause, privacy: .public)")
            self.apply(self.machine.abort(.audio))
          }
        })
      do {
        // The live view's session, opened on the first press and kept until the scene ends: later presses only start
        // the engine (no category switch, no `setActive`).
        try LiveAudioSession.acquire(holder)
        try capture.start()
        self.capture = capture
      } catch {
        log.error("device \(device, privacy: .public) capture failed: \(String(describing: error), privacy: .public)")
        // No session is held for a talk that could not start; the next press acquires it again.
        LiveAudioSession.release(holder)
        // `perform` is mid-`apply`: end the attempt after it returns.
        Task { apply(machine.abort(.audio)) }
      }
    case .stopCapture:
      capture?.stop()
      capture = nil
    case .send(let seq, let body):
      guard let sid = machine.currentSid else { return }
      Task {
        let result = await WatchHub.shared.authorized(hub: hub) { base, token in
          WatchTalkWire.audioRequest(hub: base, token: token, deviceId: device, sid: sid, seq: seq, body: body)
        }
        apply(machine.chunkAnswered(seq: seq, Self.chunkOutcome(result), nowMs: Self.nowMs))
      }
    case .closeSession(let sid):
      Task {
        _ = await WatchHub.shared.authorized(hub: hub) { base, token in
          WatchTalkWire.closeRequest(hub: base, token: token, deviceId: device, sid: sid)
        }
      }
    }
  }

  private static func refusal(_ http: HTTPURLResponse, _ data: Data) -> WatchTalkWire.Refusal {
    WatchTalkWire.decodeRefusal(
      status: http.statusCode, data: data, header: http.value(forHTTPHeaderField: "X-Live-Refusal"),
      retryAfter: http.value(forHTTPHeaderField: "Retry-After"))
  }

  static func openOutcome(_ result: WatchHubResult) -> WatchTalkOpenOutcome {
    switch result {
    case .unpaired: return .unpaired
    case .unreachable, .oversize: return .unreachable
    case .response(let data, let http):
      if http.statusCode == 201 || http.statusCode == 200, let session = WatchTalkWire.decodeSession(data) {
        return .opened(session)
      }
      let refused = refusal(http, data)
      // A 2xx the watch cannot use (another codec) is a refusal it cannot fix either.
      return .refused(refused.reason == .other && (200..<300).contains(http.statusCode) ? WatchTalkWire.Refusal(reason: .badRequest) : refused)
    }
  }

  static func chunkOutcome(_ result: WatchHubResult) -> WatchTalkChunkOutcome {
    switch result {
    case .unpaired: return .unpaired
    case .unreachable, .oversize: return .lost
    case .response(let data, let http):
      if (200..<300).contains(http.statusCode) { return .accepted }
      switch refusal(http, data).reason {
      case .sessionGone: return .sessionGone
      case .overloaded: return .lost
      default: return .rejected
      }
    }
  }
}
