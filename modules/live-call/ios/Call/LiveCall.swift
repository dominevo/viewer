import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// One answered doorbell call, from the ring to its end: the one owner that joins a `CallLine`, its carrier, the audio
/// and the time. Everything is called on the call's serial queue.
///
/// Nothing is played and nothing of the microphone is touched before both the answer and the system's activation of the
/// audio session. It holds no login and writes no log.
public final class LiveCall {
  static let activationMaxMs = 2000
  /// The line to the camera is open within this after the answer holds, whatever there is to hear.
  static let openMaxMs = 3000
  /// A camera that says it is waking up has this long, as talk gives it.
  static let wakingMaxMs = 20_000
  static let reconnectMaxMs = 10_000
  static let redialEveryMs = 1000
  static let longestMs = 10 * 60 * 1000
  /// So long after the last change of route or hardware the engine is built again.
  static let settleMs = 300
  /// A frame is handed to the player so much before its moment, so that the player does not run dry between two.
  static let leadMs = 40
  /// A rebuild that fails is tried again for so long, every `settleMs`.
  static let rebuildMaxMs = 3000
  /// The system took the audio and gave nothing back for so long: the call is over.
  static let interruptedMaxMs = 60_000
  /// The converter of the microphone holds a few samples back, so a sample is a little older than it is counted:
  /// so much after an unmute is still cut.
  static let unmuteGuardMs = 20
  /// Nothing happened for so long with sound waiting: the phone slept, and what waited is old.
  static let jumpMs = 1000

  private let clock: CallClock
  private let audio: CallAudio
  private let makers: CarrierMakers
  private let news: (LiveCallNews) -> Void

  /// The ways to the hub, the one in use first.
  private var hubs: [HubAccess] = []
  private var hub: HubAccess? { hubs.first }
  private var camera = 0
  private var line: CallLine?
  private var carrier: Carrier?
  /// Of the line and carrier that are on. What comes for an earlier one is nobody's.
  private var generation = 0
  private var isGreeted = false
  /// Dials in a row that did not get to the hub's greeting, and since when the first of them runs.
  private var failedWays = 0
  private var downSinceMs: Int?
  private var canTalk: Bool?
  private var buffer = JitterBuffer()
  private var framer = VoiceFramer()

  private var end: LiveCallEnd?
  private var answeredMs: Int?
  /// When the system was told that the answer holds: it activates the audio only after that.
  private var fulfilledMs: Int?
  private var isActivated = false
  private var wasActivated = false
  private var isAudioOn = false
  /// The line to the camera was open once.
  private var wasLive = false
  private var sound = CameraSound.pending
  private var lostMs: Int?
  private var isReconnecting = false
  private var isDialDue = false
  private var dialledMs = 0
  private var redialAtMs: Int?
  private var rebuildAtMs: Int?
  /// When the engine began to be built again, until it runs. `nil` for the first start, which may not fail.
  private var rebuildSinceMs: Int?
  private var deactivatedMs: Int?

  private var isMuted = true
  /// Unmuted at least once on this line: the tap is there whenever the audio is.
  private var usesMicrophone = false
  private var isMicrophoneOpen = false
  private var isMicrophoneDenied = false
  private var unmutedMs = 0
  /// The first open that failed with a rebuild pending, until one succeeds.
  private var microphoneFailedMs: Int?
  /// An unmute was not taken: the status is said again, also unchanged, so that a mute button outside follows.
  private var isStatusOwed = false
  private var route = CallRoute.automatic

  private var lastMs: Int
  private var alarmAtMs: Int?
  private var alarm = 0
  private var said = LiveCallStatus(state: .preparing)
  /// Told after the work, so that who listens finds the call in order.
  private var refusals: [TalkRefusal] = []

  public init(clock: CallClock, audio: CallAudio, carriers: CarrierMakers, news: @escaping (LiveCallNews) -> Void) {
    self.clock = clock
    self.audio = audio
    makers = carriers
    self.news = news
    lastMs = clock.now
  }

  public var status: LiveCallStatus {
    LiveCallStatus(
      state: state, isMuted: isMuted, route: route, isMicrophoneDenied: isMicrophoneDenied, isConnected: isGreeted, sound: sound,
      isHubOutOfReach: isHubOutOfReach)
  }

  private var isHubOutOfReach: Bool {
    guard !hubs.isEmpty else { return false }
    return failedWays >= hubs.count || downSinceMs.map { clock.now - $0 >= Self.openMaxMs } == true
  }

  private var state: LiveCallState {
    if let end { return .ended(end) }
    if isReconnecting { return .reconnecting }
    if wasLive { return .live }
    if answeredMs != nil { return .connecting }
    return isGreeted ? .ringing : .preparing
  }

  /// A call dropped without `end` gives its audio and its carrier back. It can be dropped on any thread.
  deinit {
    let carrier = carrier
    let audio = isAudioOn ? audio : nil
    guard carrier != nil || audio != nil else { return }
    clock.soon {
      audio?.stop()
      carrier?.close(code: LiveProtocol.CloseCode.normal)
    }
  }

  // MARK: - Inputs

  /// While it rings: the way to the hub is opened, and no sound is asked for. `other`: a second way, taken when a
  /// line is lost before the hub greets it.
  public func prepare(camera: Int, hub: HubAccess, other: HubAccess? = nil) {
    enter {
      guard self.hubs.isEmpty else { return }
      self.camera = camera
      self.hubs = [hub] + [other].compactMap { $0 }
      self.dial()
    }
  }

  /// Other ways to the same hub, from a new pass. A line that got to the hub stays; else one is dialled at once.
  public func reroute(hub: HubAccess, other: HubAccess? = nil) {
    enter {
      guard !self.hubs.isEmpty else { return }
      self.hubs = [hub] + [other].compactMap { $0 }
      self.failedWays = 0
      self.downSinceMs = nil
      guard !self.isGreeted else { return }
      self.carrier?.close(code: LiveProtocol.CloseCode.normal)
      self.carrier = nil
      self.line = nil
      self.dial()
    }
  }

  /// `fulfilled: false`: the system is told later, with `answerFulfilled`, and only then is its activation and the
  /// first sound waited for.
  public func answer(fulfilled: Bool = true) {
    enter {
      guard self.answeredMs == nil else { return }
      self.answeredMs = self.clock.now
      if fulfilled { self.fulfilledMs = self.clock.now }
      if self.isDialDue { self.dial() }
      self.onLine { $0.answer(now: $1) }
      self.startAudio()
    }
  }

  public func answerFulfilled() {
    enter {
      guard self.answeredMs != nil, self.fulfilledMs == nil else { return }
      self.fulfilledMs = self.clock.now
    }
  }

  /// The system activated the audio session.
  public func systemActivated() {
    enter {
      self.isActivated = true
      self.wasActivated = true
      self.deactivatedMs = nil
      self.startAudio()
    }
  }

  /// The system took the audio session, for an interruption or at the end. The line to the hub stays.
  public func systemDeactivated() {
    enter {
      self.isActivated = false
      if self.wasActivated { self.deactivatedMs = self.deactivatedMs ?? self.clock.now }
      self.stopAudio()
    }
  }

  /// An unmute that is not taken is answered with a status that says muted.
  public func setMuted(_ muted: Bool) {
    enter {
      // While the link is lost the microphone stays closed.
      guard self.lostMs == nil else { return self.isStatusOwed = !muted }
      if muted {
        self.mute()
        self.isStatusOwed = false
      } else if self.canTalk == false {
        self.refused(.noRight)
      } else {
        if self.isMuted {
          self.unmutedMs = self.clock.now
          self.framer.clear()
        }
        self.isMuted = false
        self.usesMicrophone = true
        self.microphoneFailedMs = nil
        self.openMicrophone()
      }
    }
  }

  public func setRoute(_ route: CallRoute) {
    enter {
      self.route = route
      self.audio.setRoute(route)
    }
  }

  public func end(_ cause: LiveCallEnd) {
    enter { self.finish(cause) }
  }

  // MARK: - One entry

  /// Every input and every event of the outside goes through here. What was due is done first, so that nothing late is
  /// taken for on time.
  private func enter(_ body: () -> Void) {
    guard end == nil else { return }
    let now = clock.now
    if now - lastMs > Self.jumpMs {
      buffer.clear()
      framer.clear()
    }
    lastMs = now
    pass()
    if end == nil { body() }
    if end == nil { pass() }
    if end == nil { setAlarm() }
    publish()
  }

  private func publish() {
    let status = status
    if status != said || isStatusOwed {
      isStatusOwed = false
      said = status
      news(.status(status))
    }
    while !refusals.isEmpty { news(.talkRefused(refusals.removeFirst())) }
  }

  private var deadlines: [(atMs: Int, end: LiveCallEnd)] {
    var all: [(Int, LiveCallEnd)] = []
    if let answeredMs {
      all.append((answeredMs + Self.longestMs, .tooLong))
    }
    if let fulfilledMs {
      if !wasActivated { all.append((fulfilledMs + Self.activationMaxMs, .audioUnavailable)) }
      if !wasLive { all.append((fulfilledMs + (sound == .waking ? Self.wakingMaxMs : Self.openMaxMs), .failed)) }
    }
    if let lostMs, wasLive {
      all.append((lostMs + (sound == .waking ? Self.wakingMaxMs : Self.reconnectMaxMs), .connectionLost))
    }
    if let deactivatedMs { all.append((deactivatedMs + Self.interruptedMaxMs, .interrupted)) }
    return all
  }

  private func pass() {
    let now = clock.now
    // In the order of the list: of two that passed together the first is told.
    if let due = deadlines.first(where: { $0.atMs <= now }) { return finish(due.end) }
    if let rebuildAtMs, rebuildAtMs <= now {
      self.rebuildAtMs = nil
      let since = rebuildSinceMs ?? now
      stopAudio()
      rebuildSinceMs = since
      startAudio()
    }
    if let redialAtMs, redialAtMs <= now { dial() }
    if let next = line?.nextMs, next <= now { onLine { $0.tick(now: $1) } }
    play()
  }

  private func setAlarm() {
    let outAtMs = downSinceMs.map { $0 + Self.openMaxMs }.flatMap { $0 > clock.now ? $0 : nil }
    let moments =
      deadlines.map(\.atMs)
      + [rebuildAtMs, redialAtMs, line?.nextMs, buffer.nextAtMs.map { $0 - Self.leadMs }, outAtMs].compactMap { $0 }
    guard let next = moments.min(), alarmAtMs.map({ next < $0 }) ?? true else { return }
    alarmAtMs = next
    alarm += 1
    let set = alarm
    clock.after(max(1, next - clock.now)) { [weak self] in
      guard let self, self.alarm == set else { return }
      self.alarmAtMs = nil
      self.enter {}
    }
  }

  // MARK: - The line

  private func dial() {
    guard end == nil, let hub else { return }
    isDialDue = false
    redialAtMs = nil
    dialledMs = clock.now
    downSinceMs = downSinceMs ?? clock.now
    generation += 1
    var next = CallLine(camera: camera)
    if answeredMs != nil { _ = next.answer(now: clock.now) }
    line = next
    switch CarrierRoute.of(hub.address) {
    case .socket:
      hub.ticket(reply { call, ticket in call.open(ticket.flatMap { call.makers.socket(hub.address, $0) }) })
    case .channel: open(makers.channel(hub.channel))
    case nil: finish(.failed)
    }
  }

  private func open(_ made: Carrier?) {
    guard let made else { return linkLost([]) }
    carrier = made
    let generation = generation
    made.open { [weak self] event in
      guard let self, self.generation == generation else { return }
      self.enter { self.heard(event) }
    }
  }

  /// A closure of the outside, on the call's queue, and only for the line that asked.
  private func reply<Value>(_ take: @escaping (LiveCall, Value) -> Void) -> (Value) -> Void {
    let generation = generation
    return { [weak self, clock] value in
      clock.soon {
        guard let self, self.generation == generation else { return }
        self.enter { take(self, value) }
      }
    }
  }

  private func heard(_ event: CarrierEvent) {
    switch event {
    case .opened: onLine { $0.carrierOpened(now: $1) }
    case .text(let text): onLine { $0.text(text, now: $1) }
    case .bytes(let bytes): onLine { $0.binary(bytes, now: $1) }
    case .ended: onLine { $0.carrierEnded(now: $1) }
    }
  }

  private func onLine(_ step: (inout CallLine, Int) -> [CallEffect]) {
    guard var changed = line else { return }
    let effects = step(&changed, clock.now)
    line = changed
    act(effects)
  }

  private func act(_ effects: [CallEffect]) {
    for effect in effects {
      guard case .told(.ended(let reason)) = effect else { continue }
      switch reason {
      case .connectionLost, .noAnswer: return linkLost(effects)
      case .hungUp: return finish(.hungUp, effects)
      default: return finish(.hub(reason), effects)
      }
    }
    effects.forEach(apply)
  }

  private func apply(_ effect: CallEffect) {
    switch effect {
    case .send(let message): carrier?.send(message)
    case .sendVoice(let message): carrier?.send(message)
    case .closeCarrier(let code): carrier?.close(code: code)
    case .askTalkSession(let ask): askTalk(nil, ask)
    case .renewTalkSession(let session, let ask): askTalk(session, ask)
    case .soundConfig(let config): audio.sound(config)
    case .sound(let frame):
      sound = .on
      if isAudioOn { buffer.arrived(frame, now: clock.now) }
    case .told(let news): take(news)
    }
  }

  private func take(_ news: CallNews) {
    guard end == nil else { return }
    switch news {
    case .ready:
      isGreeted = true
      failedWays = 0
      downSinceMs = nil
    case .reopening: sourceLost()
    case .state("waking"): sound = .waking
    case .silent: sound = .silent
    case .opened(let hasSound, let canTalk):
      // The line is open: the call is on, and the link is back, also while the audio is interrupted.
      wasLive = true
      lostMs = nil
      isReconnecting = false
      sound = hasSound ? .on : .silent
      self.canTalk = canTalk
      if !canTalk, usesMicrophone {
        closeMicrophone()
        usesMicrophone = false
        refused(.noRight)
      }
    case .talk(.refused(let reason)): refused(reason)
    // A talk that ends while the audio is interrupted ends for want of a voice: the person's choice stays, and the
    // next activation asks again.
    case .talk(.ended): if isAudioOn { isMuted = true }
    default: break
    }
  }

  /// The line stays and its sound is asked for again: the microphone is shut and the person is muted, as after a
  /// lost link, and the same time is given for the sound to come back.
  private func sourceLost() {
    buffer.clear()
    closeMicrophone()
    usesMicrophone = false
    isMuted = true
    canTalk = nil
    sound = .pending
    if lostMs == nil {
      lostMs = clock.now
      isReconnecting = wasLive
    }
  }

  /// Here and on the line, which may be waiting to ask for the talk.
  private func mute() {
    isMuted = true
    onLine { $0.setMuted(true, now: $1) }
  }

  private func refused(_ reason: TalkRefusal) {
    mute()
    isStatusOwed = true
    framer.clear()
    refusals.append(reason)
  }

  private func askTalk(_ session: Secret?, _ ask: TalkAsk) {
    hub?.talkSession(
      camera, session,
      reply { (call: LiveCall, answer: TalkReply) in
        call.onLine { line, now in
          switch answer {
          case .granted(let granted): return line.sessionGranted(granted, ask: ask, now: now)
          case .refused(let status, let reason): return line.sessionRefused(status: status, reason: reason, ask: ask, now: now)
          }
        }
      })
  }

  /// The line is over and the call is not: what it had to say is said, the microphone is closed, and another is dialled.
  private func linkLost(_ effects: [CallEffect]) {
    let old = carrier
    generation += 1
    carrier = nil
    line = nil
    for effect in effects {
      switch effect {
      case .send(let message): old?.send(message)
      case .closeCarrier(let code): old?.close(code: code)
      default: break
      }
    }
    // This way did not get as far as the hub's greeting: the next dial takes the other.
    if !isGreeted {
      failedWays += 1
      if hubs.count > 1 { hubs.append(hubs.removeFirst()) }
      // A ringing call dials again only at the answer: the time of a way it has not tried does not run.
      if answeredMs == nil, failedWays < hubs.count { downSinceMs = nil }
    }
    isGreeted = false
    canTalk = nil
    // A camera that is waking keeps its longer wait, from the same start, until a line opens.
    if sound != .waking { sound = .pending }
    buffer.clear()
    closeMicrophone()
    usesMicrophone = false
    isMuted = true
    // While it only rings, the answer dials.
    guard answeredMs != nil else { return isDialDue = true }
    if lostMs == nil {
      lostMs = clock.now
      isReconnecting = wasLive
    }
    redialAtMs = max(clock.now, dialledMs + Self.redialEveryMs)
  }

  // MARK: - The audio

  private func startAudio() {
    guard end == nil, answeredMs != nil, isActivated, !isAudioOn else { return }
    buffer.clear()
    let isStarted = audio.start { [weak self] event in
      guard let self else { return }
      self.enter { self.heard(event) }
    }
    guard isStarted else {
      guard let since = rebuildSinceMs, clock.now - since < Self.rebuildMaxMs else { return finish(.audioUnavailable) }
      return rebuildAtMs = clock.now + Self.settleMs
    }
    rebuildSinceMs = nil
    isAudioOn = true
    if usesMicrophone { openMicrophone() }
  }

  private func stopAudio() {
    rebuildAtMs = nil
    rebuildSinceMs = nil
    guard isAudioOn else { return }
    isAudioOn = false
    isMicrophoneOpen = false
    buffer.clear()
    framer.clear()
    audio.stop()
  }

  private func heard(_ event: CallAudioEvent) {
    switch event {
    case .changed: rebuildAtMs = clock.now + Self.settleMs
    case .microphone(let samples, let ageMs):
      guard isMicrophoneOpen else { return }
      let perMs = VoiceRate.samplesPerSecond / 1000
      let spokenMs = clock.now - ageMs
      // What was spoken before the unmute is never sent. While muted all of it goes on to the line, which sends
      // silence in its place.
      let cut = isMuted ? 0 : min(samples.count, max(0, unmutedMs + Self.unmuteGuardMs - spokenMs) * perMs)
      for frame in framer.add(Array(samples.dropFirst(cut)), endedAtMs: spokenMs + samples.count / perMs) {
        let waiting = carrier?.waitingBytes ?? 0
        onLine { $0.voice(frame, now: $1, waitingBytes: waiting) }
      }
    }
  }

  private func openMicrophone() {
    guard isAudioOn else { return }
    guard !isMicrophoneOpen else { return unmuteLine() }
    audio.openMicrophone { [weak self] result in
      guard let self else { return }
      self.enter { self.opened(result) }
    }
  }

  private func opened(_ result: MicrophoneStart) {
    guard isAudioOn, usesMicrophone else { return }
    switch result {
    case .open:
      microphoneFailedMs = nil
      isMicrophoneOpen = true
      isMicrophoneDenied = false
      unmuteLine()
    case .denied, .failed:
      // The audio said that it no longer fits: the wish is kept for the new engine, for so long.
      if result == .failed, rebuildAtMs != nil {
        let since = microphoneFailedMs ?? clock.now
        microphoneFailedMs = since
        if clock.now - since < Self.rebuildMaxMs { return }
      }
      isMicrophoneDenied = result == .denied
      usesMicrophone = false
      mute()
      isStatusOwed = true
    }
  }

  /// The first one asks the hub for the talk. A muted person asks for nothing.
  private func unmuteLine() {
    let muted = isMuted
    onLine { $0.setMuted(muted, now: $1) }
  }

  private func closeMicrophone() {
    guard isAudioOn else { return }
    isMicrophoneOpen = false
    framer.clear()
    audio.closeMicrophone()
  }

  private func play() {
    guard isAudioOn else { return }
    for frame in buffer.due(now: clock.now + Self.leadMs) { _ = audio.play(frame.payload) }
  }

  // MARK: - The end

  /// Microphone, talk, stream, connection, engine: in this order, and once. The news of the end comes after them.
  private func finish(_ cause: LiveCallEnd, _ effects: [CallEffect]? = nil) {
    guard end == nil else { return }
    closeMicrophone()
    var farewell = effects ?? []
    if effects == nil, var last = line { farewell = last.hangUp(now: clock.now) }
    end = cause
    isMuted = true
    line = nil
    for effect in farewell {
      switch effect {
      case .send(let message): carrier?.send(message)
      case .closeCarrier(let code): carrier?.close(code: code)
      default: break
      }
    }
    generation += 1
    carrier = nil
    stopAudio()
    publish()
  }
}

/// A reflection of a call shows nothing of it: a carrier holds its ticket in an address.
extension LiveCall: CustomReflectable {
  public var customMirror: Mirror { Mirror(self, children: []) }
}
