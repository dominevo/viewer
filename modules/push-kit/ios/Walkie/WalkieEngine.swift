import AVFoundation
import Foundation
import os

/// The hub address and the credential a walkie call uses right now, or nil when this device has none.
struct WalkieAccess: Sendable {
  let hub: URL
  let token: String
}

/// `WalkieTransport` over `URLSession`: the phone and the watch differ only in where `access` comes from.
struct WalkieURLTransport: WalkieTransport {
  let access: @Sendable () async -> WalkieAccess?

  func send(_ call: WalkieCall) async -> WalkieReply {
    guard let access = await access(), let request = WalkieWire.urlRequest(hub: access.hub, token: access.token, call: call)
    else { return WalkieReply(status: 0) }
    do {
      let (data, response) = try await URLSession.shared.data(for: request)
      return WalkieReply(status: (response as? HTTPURLResponse)?.statusCode ?? 0, data: data, hub: access.hub)
    } catch {
      return WalkieReply(status: 0)
    }
  }
}

/// The mic side of one talk: packs the capture into 20 ms frames and feeds the send socket. The capture callback runs on
/// the audio thread, so the framer is behind a lock.
private final class WalkieUplink: @unchecked Sendable {
  private let lock = NSLock()
  private var framer = WalkieFramer()
  private let socket: WalkieSendSocket

  init(socket: WalkieSendSocket) { self.socket = socket }

  func push(_ bytes: [UInt8]) {
    let frames = lock.withLock { framer.append(bytes) }
    frames.forEach(socket.send)
  }

  /// The tail goes out padded, then the end message.
  func finish() {
    if let tail = lock.withLock({ framer.flush() }) { socket.send(tail) }
    socket.end()
  }
}

/// The walkie, end to end on one device: the floor machine decides, this class does the IO its effects ask for (hub
/// calls, sockets, microphone, speaker). The host (the phone's Push to Talk channel, the watch's call) owns the audio
/// SESSION and calls `press` only once the microphone may run, and `receive` once the speaker may play.
@MainActor
final class WalkieEngine {
  private let log = Logger(subsystem: "walkie", category: "engine")
  private let access: @Sendable () async -> WalkieAccess?
  private let hub: WalkieHubAPI
  private var floor: WalkieFloor
  private var capture: TalkCapture?
  private var uplink: WalkieUplink?
  private var listener: WalkieListenSocket?
  private var player: WalkiePlayer?
  private var draining = false
  private var gate = WalkieEndGate()
  private var silence: WalkieSilenceRule?
  private var silenceTask: Task<Void, Never>?

  /// The phase after every event, for the UI and the host.
  var onPhase: ((WalkiePhase) -> Void)?
  /// A talk or a listen ended; the host releases its audio session.
  var onEnd: ((WalkieEnd) -> Void)?

  init(
    doNotDisturb: Bool, transport: WalkieTransport, identity: @escaping @Sendable () async -> WalkieIdentity?,
    access: @escaping @Sendable () async -> WalkieAccess?
  ) {
    self.access = access
    hub = WalkieHub(transport: transport, identity: identity)
    floor = WalkieFloor(doNotDisturb: doNotDisturb)
  }

  var phase: WalkiePhase { floor.phase }
  var doNotDisturb: Bool { floor.doNotDisturb }

  func press(_ target: WalkieTarget) { dispatch(.press(target)) }
  func release() { dispatch(.release) }
  /// The device that spoke last, kept past the end of its session so a reply can target it.
  private(set) var lastSpeakerDeviceId: Int?

  func receive(_ voice: WalkieIncoming) {
    if let from = voice.fromDeviceId { lastSpeakerDeviceId = from }
    dispatch(.incoming(voice))
  }

  /// Hold-to-reply: a talk to whoever spoke last. Logged and dropped when nobody has.
  func reply() {
    guard let id = lastSpeakerDeviceId else { log.warning("reply dropped: no speaker to answer"); return }
    press(.device(id))
  }
  func abort() {
    gate.discard()
    dispatch(.abort)
    // A tail, a socket or the audio engine may outlive the phase (the end waits for the drain): stop them too.
    if player != nil || listener != nil { closeListen() }
  }

  /// Local flag plus the hub's (which stops waking this device at all). The hub call is best effort and logged.
  func setDoNotDisturb(_ enabled: Bool) {
    dispatch(.setDoNotDisturb(enabled))
    let hub = self.hub
    Task {
      if await !hub.setDoNotDisturb(enabled) { log.warning("setWalkieDnd refused or unreachable (enabled \(enabled, privacy: .public))") }
    }
  }

  /// The rows; the hub's own do-not-disturb flag, when it answered one, becomes this device's.
  func targets() async -> [WalkieTargetEntry]? {
    guard let answer = await hub.targets() else { return nil }
    if let dnd = answer.dnd, dnd != floor.doNotDisturb { dispatch(.setDoNotDisturb(dnd)) }
    return answer.entries
  }

  private func dispatch(_ event: WalkieEvent) {
    let before = floor.phase
    let effects = floor.handle(event)
    for effect in effects { run(effect) }
    if case .ended(let end) = floor.phase, floor.phase != before {
      if let now = gate.ended(end, playingTail: draining) { onEnd?(now) }
      // A listen that ended normally is acknowledged when its tail has been played, not now.
      if !draining { floor.handle(.acknowledge).forEach(run) }
    }
    onPhase?(floor.phase)
  }

  private func run(_ effect: WalkieEffect) {
    switch effect {
    case .startTalk(let target):
      let hub = self.hub
      Task { [weak self] in
        let result = await hub.start(target)
        if case .started(let session) = result {
          log.notice("walkie start: woken \(session.woken ?? -1, privacy: .public) skipped \(session.skipped.count, privacy: .public)")
          for skip in session.skipped {
            log.warning("walkie skipped device \(skip.deviceId, privacy: .public): \(String(describing: skip.reason), privacy: .public)")
          }
        }
        self?.dispatch(.started(result))
      }
    case .beginStreaming(let session): beginStreaming(session)
    case .stopStreaming(let sessionId): stopStreaming(sessionId)
    case .openListen(let voice): openListen(voice)
    case .finishListen:
      // The speaker is done: the tail drains in silence, which the watchdog must not call an idle end.
      silenceTask?.cancel()
      silenceTask = nil
      silence?.finish()
      draining = true
      player?.finish()
    case .closeListen: closeListen()
    case .drop(let why): log.warning("dropped: \(why, privacy: .public)")
    }
  }

  // MARK: talk

  private func beginStreaming(_ session: WalkieSession) {
    Task { [weak self] in
      guard let self = self, let access = await self.access() else { return self?.dispatch(.sendFailed("no credential")) ?? () }
      self.startUplink(session, token: access.token)
    }
  }

  private func startUplink(_ session: WalkieSession, token: String) {
    // The finger may have been lifted while the credential was read.
    guard case .talking(let current) = floor.phase, current == session else { return }
    let socket = WalkieSendSocket(url: session.sendURL, token: token) { [weak self] why, status in
      Task { @MainActor in
        if let status, status >= 400 { self?.dispatch(.sendRejected(status: status)) } else { self?.dispatch(.sendFailed(why)) }
      }
    }
    let uplink = WalkieUplink(socket: socket)
    let capture = TalkCapture(
      onBytes: { uplink.push($0) },
      onInterrupted: { [weak self] why in Task { @MainActor in self?.dispatch(.sendFailed("capture \(why)")) } })
    do {
      socket.open()
      try capture.start()
    } catch {
      socket.cancel()
      dispatch(.sendFailed("microphone: \(error)"))
      return
    }
    self.uplink = uplink
    self.capture = capture
  }

  private func stopStreaming(_ sessionId: String) {
    capture?.stop()
    capture = nil
    uplink?.finish()
    uplink = nil
    let hub = self.hub
    Task { [log] in
      if await !hub.release(sessionId: sessionId) { log.warning("walkieRelease not confirmed") }
    }
  }

  // MARK: listen

  private func openListen(_ voice: WalkieIncoming) {
    closeListen()
    gate.discard()
    draining = false
    guard let player = WalkiePlayer(onDrained: { [weak self] in Task { @MainActor in self?.drained() } }) else {
      dispatch(.listenFailed("no playback format"))
      return
    }
    do { try player.start() } catch {
      dispatch(.listenFailed("speaker: \(error)"))
      return
    }
    self.player = player
    Task { [weak self] in
      guard let self = self else { return }
      let token = await self.access()?.token
      let listener = WalkieListenSocket(
        url: voice.listenURL, token: token,
        onMessage: { [weak self] message in
          switch message {
          case .frames(let data):
            player.push(data)
            Task { @MainActor in self?.silence?.frame(atMs: Self.nowMs()) }
          case .ended(let reason): Task { @MainActor in self?.dispatch(.listenEnded(reason: reason)) }
          case .ignored: break
          }
        },
        onFailure: { [weak self] why, status in
          Task { @MainActor in
            if let status, status >= 400 { self?.dispatch(.listenRejected(status: status)) } else { self?.dispatch(.listenFailed(why)) }
          }
        })
      guard case .receiving(let current) = self.floor.phase, current == voice else { return listener.close() }
      self.listener = listener
      listener.open()
      self.watchSilence()
    }
  }

  private static func nowMs() -> Int { Int(DispatchTime.now().uptimeNanoseconds / 1_000_000) }

  /// Safety net for a hub that vanished without `ended`: the same attach / idle / max rule the hub applies.
  private func watchSilence() {
    silence = WalkieSilenceRule(startedAtMs: Self.nowMs())
    silenceTask?.cancel()
    silenceTask = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 500_000_000)
        guard let self, !Task.isCancelled, let rule = self.silence else { return }
        switch rule.verdict(atMs: Self.nowMs()) {
        case .live: continue
        case .idle:
          self.log.warning("listen silent past the attach/idle window: ending")
          return self.dispatch(.listenEnded(reason: .idle))
        case .max:
          self.log.warning("listen past the maximum length: ending")
          return self.dispatch(.listenEnded(reason: .max))
        }
      }
    }
  }

  private func drained() {
    guard draining else { return }
    let end = gate.drained()
    closeListen()
    if let end { onEnd?(end) }
    floor.handle(.acknowledge).forEach(run)
    onPhase?(floor.phase)
  }

  private func closeListen() {
    silenceTask?.cancel()
    silenceTask = nil
    silence = nil
    listener?.close()
    listener = nil
    player?.stop()
    player = nil
    draining = false
  }
}
