import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

/// The one native owner of the doorbell calls of an iPhone whose live protocol is the hub's: it joins what the system's
/// call layer says, the pass the hub gives for a ring, and the `LiveCall` of it.
///
/// What it is told (the public functions) comes on one thread, the system's (the main one). What it does runs on the
/// calls' own queue, and what it answers may come on that queue: whoever hears it hops back.
public final class DoorbellCalls {
  /// The answer of the person is fulfilled or failed within this of the pass the call uses.
  static let answerMaxMs = 3000
  /// While the call waits for a pass, the answer has this long instead, from the answer itself. A ring that is not
  /// answered waits as long as it rings.
  static let passWaitMaxMs = 8000
  /// The pass of a call is asked again so often: it lives 10 min after the last ask, and a call may last as long, so
  /// one of these may fail.
  static let passRenewMs = 4 * 60 * 1000

  private let queue: CallClock
  private let isChosen: () -> Bool
  private let makeAudio: () -> CallAudio
  private let carriers: CarrierMakers
  private let passes: CallLive
  private let send: HubSend
  private let prepareAudio: (Int) -> Void
  private weak var system: CallSystem?
  private let log: (_ line: String, _ camera: Int) -> Void

  // Of the system's thread. The protocol of a ring is the one of the moment it rang.
  private var native: Set<UUID> = []
  private var others: Set<UUID> = []
  /// The calls a pass can be handed to, to refuse another camera's at once.
  private var handable: [UUID: DoorbellRing] = [:]
  private var owners = AudioOwners()

  // Of the calls' queue.
  private var calls: [UUID: Call] = [:]

  private final class Call {
    let ring: DoorbellRing
    var live: LiveCall?
    let over = Flag()
    /// Of the pass the call uses, once it has one.
    var token: PassToken?
    var isOwnPass = false
    var ways: [URL] = []
    var need = PassNeed()
    /// The last `needsPass` told.
    var saidNeed = false
    var passWaitEndsMs = 0
    var connectEndsMs = 0
    var isAnswered = false
    var isFulfilled = false
    var wasLive = false
    var didAsk = false
    /// It got a pass of its own: the credential that tells the hub of the end.
    var tellsHub = false
    var isSystemMuted = false
    var answer: ((Bool) -> Void)?
    /// What the hub said instead of a pass.
    var refusal: PassOutcome?

    init(_ ring: DoorbellRing) { self.ring = ring }
  }

  /// `isChosen`: is the hub's live protocol the phone's choice. `prepareAudio` sets the category of the audio session,
  /// and activates nothing.
  public init(
    queue: CallClock, isChosen: @escaping () -> Bool, audio: @escaping () -> CallAudio, carriers: CarrierMakers,
    passes: @escaping CallLive, send: @escaping HubSend, prepareAudio: @escaping (Int) -> Void, system: CallSystem,
    log: @escaping (_ line: String, _ camera: Int) -> Void
  ) {
    self.queue = queue
    self.isChosen = isChosen
    makeAudio = audio
    self.carriers = carriers
    self.passes = passes
    self.send = send
    self.prepareAudio = prepareAudio
    self.system = system
    self.log = log
  }

  // MARK: - What the system's call layer says

  /// `report` tells the system of the incoming call. It runs first and at once, whatever follows. `true`: the sound of
  /// this call is this owner's.
  @discardableResult
  public func ring(_ ring: DoorbellRing, report: () -> Void) -> Bool {
    report()
    if native.contains(ring.uuid) { return true }
    guard !others.contains(ring.uuid) else { return false }
    guard isChosen() else {
      others.insert(ring.uuid)
      return false
    }
    native.insert(ring.uuid)
    handable[ring.uuid] = ring
    queue.soon { self.begin(ring) }
    return true
  }

  public func isNative(_ uuid: UUID) -> Bool { native.contains(uuid) }

  /// `done` is called once: `true` when the answer can be fulfilled, `false` when it has to fail.
  public func answer(_ uuid: UUID, done: @escaping (Bool) -> Void) {
    owners.answered(uuid, isWalkie: false)
    queue.soon { self.answered(uuid, done) }
  }

  public func end(_ uuid: UUID, _ how: RingEnd) {
    owners.ended(uuid)
    others.remove(uuid)
    guard native.remove(uuid) != nil else { return }
    handable[uuid] = nil
    queue.soon {
      guard let call = self.calls[uuid] else { return }
      self.close(call, how.cause, hangsUp: how.hangsUp)
    }
  }

  /// The system forgot every call.
  public func reset() {
    for uuid in Array(native) { end(uuid, .reset) }
    others = []
    owners = AudioOwners()
  }

  /// The mute button, the system's or the app's.
  public func mute(_ uuid: UUID, muted: Bool) {
    queue.soon {
      guard let call = self.calls[uuid], call.isAnswered else { return }
      call.isSystemMuted = muted
      call.live?.setMuted(muted)
    }
  }

  /// A mute request of this owner's own (`CallSystem.mute`) came back: the system's button shows `muted`. It is not
  /// the person's word, and the call is not changed; the button is asked again if the call has moved on.
  public func echoed(_ uuid: UUID, muted: Bool) {
    queue.soon {
      guard let call = self.calls[uuid], call.isAnswered else { return }
      call.isSystemMuted = muted
      self.follow(call)
    }
  }

  public func setRoute(_ uuid: UUID, _ route: CallRoute) {
    queue.soon { self.calls[uuid]?.live?.setRoute(route) }
  }

  public func walkieAnswered(_ uuid: UUID) {
    owners.answered(uuid, isWalkie: true)
    queue.soon { self.silence(except: nil) }
  }

  public func walkieEnded(_ uuid: UUID) { owners.ended(uuid) }

  /// A doorbell call of this owner holds the audio session.
  public var holdsAudio: Bool { owners.hasDoorbell }

  /// The system activated the audio session. `true`: it is a doorbell call of this owner that it is for.
  @discardableResult
  public func activated() -> Bool {
    guard let uuid = owners.doorbell else { return false }
    queue.soon { self.calls[uuid]?.live?.systemActivated() }
    return true
  }

  public func deactivated() {
    queue.soon { self.silence(except: nil) }
  }

  /// A pass the app's JavaScript got for a ring, over its own signed-in connection to `address`. `livesMs`: how long it
  /// is good for, held to an hour. It is used only while the call says `needsPass`. `nil`: nothing against it, else why it
  /// is refused: `expired`, `camera` (not the call's) or a word of `HandedAddress`.
  @discardableResult
  public func handPass(callId: String, address: String, token: Secret, camera: Int, livesMs: Int) -> String? {
    switch HandedAddress.read(address) {
    case .failure(let why): return why.rawValue
    case .success(let url):
      guard livesMs > 0 else { return "expired" }
      let lives = min(livesMs, PassNeed.livesMaxMs)
      if let own = handable.values.first(where: { $0.callId == callId }), own.camera != camera { return "camera" }
      queue.soon {
        guard let call = self.calls.values.first(where: { $0.ring.callId == callId }), call.ring.camera == camera
        else { return }
        guard call.need.needs(now: self.queue.now) else { return }
        call.need.handed(endsMs: self.queue.now + lives)
        self.use(call, CallPass(address: url, camera: camera, token: token), isOwn: false)
        self.watchNeed(call)
      }
      return nil
    }
  }

  // MARK: - The calls, on their queue

  private func begin(_ ring: DoorbellRing) {
    let call = Call(ring)
    call.live = LiveCall(clock: queue, audio: makeAudio(), carriers: carriers) { [weak self, weak call] news in
      guard let self, let call else { return }
      self.heard(call, news)
    }
    calls[ring.uuid] = call
    ask(call, .get)
  }

  private func answered(_ uuid: UUID, _ done: @escaping (Bool) -> Void) {
    guard let call = calls[uuid], !call.isAnswered, let live = call.live else { return done(false) }
    call.isAnswered = true
    call.answer = done
    call.passWaitEndsMs = queue.now + Self.passWaitMaxMs
    call.connectEndsMs = queue.now + Self.answerMaxMs
    // It ended while it rang, for a word of the hub: there is nothing to answer into.
    if case .ended(let cause) = live.status.state { return finish(call, cause) }
    silence(except: uuid)
    prepareAudio(call.ring.camera)
    ask(call, .answered)
    live.answer(fulfilled: false)
    watchAnswer(call)
    follow(call)
  }

  /// Fails an answer that did not connect: while a pass is waited for the longer bound, else the connection's own.
  private func watchAnswer(_ call: Call) {
    guard call.answer != nil else { return }
    let waits = call.token == nil || call.need.needs(now: queue.now) || call.live?.status.isHubOutOfReach == true
    let left = (waits ? call.passWaitEndsMs : call.connectEndsMs) - queue.now
    guard left > 0 else {
      log(waits ? "call: no pass in time for the answer" : "call: the answer was not connected in time", call.ring.camera)
      return finish(call, .failed)
    }
    queue.after(left) { [weak self, weak call] in
      guard let self, let call else { return }
      self.watchAnswer(call)
    }
  }

  private func silence(except uuid: UUID?) {
    for call in calls.values where call.ring.uuid != uuid && call.isAnswered { call.live?.systemDeactivated() }
  }

  private func ask(_ call: Call, _ verb: CallLiveVerb) {
    // No registration of the hub that rang: only a handed pass can serve the call.
    guard call.ring.hubKey != nil else {
      call.need.ownFailed()
      return tellNeed(call)
    }
    call.didAsk = true
    let camera = call.ring.camera
    passes(verb, call.ring) { [weak self, weak call, queue, log] status, body, asked in
      queue.soon {
        let outcome = PassOutcome.read(status: status, body: body, camera: camera, asked: asked)
        if verb == .hangUp { return log("call: hang-up told, \(status.map(String.init) ?? "no answer")", camera) }
        guard let self, let call, self.calls[call.ring.uuid] === call else { return }
        self.passed(call, outcome)
      }
    }
  }

  private func passed(_ call: Call, _ outcome: PassOutcome) {
    if case .pass(let pass) = outcome {
      call.need.own()
      // Said at once: the system's screen can end the call before the next word of it.
      let isNews = !call.tellsHub
      call.tellsHub = true
      use(call, pass, isOwn: true)
      if isNews, let live = call.live { publish(call, live.status) }
      return
    }
    log("call: no pass, \(outcome.word)", call.ring.camera)
    call.refusal = outcome
    // The hub's own no: no other door serves such a call.
    if outcome == .unknown || outcome == .noAccess { call.need.over() } else { call.need.ownFailed() }
    tellNeed(call)
    guard call.isAnswered else { return }
    if outcome == .unknown { finish(call, .cancelled) }
    if outcome == .noAccess { finish(call, .failed) }
  }

  private func use(_ call: Call, _ pass: CallPass, isOwn: Bool) {
    guard let live = call.live else { return }
    let ways = [pass.address] + [pass.other].compactMap { $0 }
    if isOwn, call.isOwnPass, let token = call.token, Set(ways) == Set(call.ways) {
      // The same ways: only the token changes, and a line that got to the hub keeps its way.
      token.replace(with: pass.token)
    } else {
      let isFirst = call.token == nil
      let token = PassToken(pass.token)
      call.token = token
      call.isOwnPass = isOwn
      call.ways = ways
      let over = call.over
      let way = { [weak self, weak call, weak token, queue, send] (address: URL) in
        HubRequest.access(pass, at: address, token: token, send: send, isOver: { over.isSet }) {
          queue.soon {
            guard let self, let call, let token, call.token === token, self.calls[call.ring.uuid] === call else { return }
            self.refused(call)
          }
        }
      }
      if isFirst {
        live.prepare(camera: pass.camera, hub: way(pass.address), other: pass.other.map(way))
        renew(call)
      } else {
        live.reroute(hub: way(pass.address), other: pass.other.map(way))
      }
    }
    call.need.reach(isOut: live.status.isHubOutOfReach)
    if call.answer != nil {
      call.connectEndsMs = queue.now + Self.answerMaxMs
      watchAnswer(call)
    }
    tellNeed(call)
  }

  /// The hub refused the token in use. A phone with its own pass asks for another itself.
  private func refused(_ call: Call) {
    log("call: the pass was refused", call.ring.camera)
    call.need.refused()
    if call.isOwnPass { ask(call, .get) }
    tellNeed(call)
  }

  private func tellNeed(_ call: Call) {
    guard let live = call.live, calls[call.ring.uuid] === call, call.need.needs(now: queue.now) != call.saidNeed else {
      return
    }
    publish(call, live.status)
  }

  /// Tells when a handed pass comes near its end.
  private func watchNeed(_ call: Call) {
    guard let at = call.need.nextMs(now: queue.now) else { return }
    queue.after(at - queue.now) { [weak self, weak call] in
      guard let self, let call else { return }
      self.tellNeed(call)
    }
  }

  private func renew(_ call: Call) {
    queue.after(Self.passRenewMs) { [weak self, weak call] in
      guard let self, let call, self.calls[call.ring.uuid] === call else { return }
      self.ask(call, .get)
      self.renew(call)
    }
  }

  private func heard(_ call: Call, _ news: LiveCallNews) {
    guard calls[call.ring.uuid] === call else { return }
    switch news {
    case .talkRefused(let reason): system?.talkRefused(call.ring, reason)
    case .status(let status):
      if status.state == .live { call.wasLive = true }
      call.need.reach(isOut: status.isHubOutOfReach)
      publish(call, status)
      // Behind the work that said it: what follows calls into the same call.
      queue.soon { [weak self, weak call] in
        guard let self, let call, self.calls[call.ring.uuid] === call else { return }
        self.follow(call)
      }
    }
  }

  private func follow(_ call: Call) {
    guard let live = call.live else { return }
    let status = live.status
    if case .ended(let cause) = status.state {
      // While it rings it keeps ringing; the answer finds it over.
      guard call.isAnswered else { return log("call: \(word(call, cause)) while it rings", call.ring.camera) }
      return finish(call, cause)
    }
    if let done = call.answer, status.isConnected {
      call.answer = nil
      call.isFulfilled = true
      done(true)
      live.answerFulfilled()
    }
    // The system's button starts unmuted and the call starts muted.
    if call.isFulfilled, live.status.isMuted != call.isSystemMuted {
      call.isSystemMuted = live.status.isMuted
      system?.mute(call.ring.uuid, muted: call.isSystemMuted)
    }
  }

  /// This side ends the call, and tells the system.
  private func finish(_ call: Call, _ cause: LiveCallEnd) {
    log("call: ended, \(word(call, cause))", call.ring.camera)
    close(call, cause, hangsUp: true)
    system?.end(call.ring.uuid, SystemCallEnd(cause))
  }

  /// The first cause wins: the call is no longer on once it is closed.
  private func close(_ call: Call, _ cause: LiveCallEnd, hangsUp: Bool) {
    guard calls.removeValue(forKey: call.ring.uuid) != nil else { return }
    call.over.set()
    call.need.over()
    call.live?.end(cause)
    call.answer?(false)
    call.answer = nil
    if let live = call.live { publish(call, live.status) }
    if hangsUp, call.didAsk { ask(call, .hangUp) }
  }

  private func publish(_ call: Call, _ status: LiveCallStatus) {
    var end: String?
    var failure: CallFailure?
    if case .ended(let cause) = status.state {
      end = word(call, cause)
      // A call that only rang has nothing to tell.
      if call.isAnswered { failure = CallFailure(cause, wasLive: call.wasLive) }
    }
    call.saidNeed = call.need.needs(now: queue.now)
    system?.state(
      DoorbellState(
        ring: call.ring, status: status, end: end, needsPass: call.saidNeed, tellsHub: call.tellsHub, failure: failure))
  }

  private func word(_ call: Call, _ cause: LiveCallEnd) -> String {
    if call.refusal == .unknown || call.refusal == .noAccess, let refusal = call.refusal { return refusal.word }
    switch cause {
    case .hungUp: return "hung-up"
    case .cancelled: return "cancelled"
    case .audioUnavailable: return "no-audio"
    case .failed: return "failed"
    case .connectionLost: return "connection-lost"
    case .tooLong: return "too-long"
    case .interrupted: return "interrupted"
    case .hub(.hubTooOld): return "hub-too-old"
    case .hub(.goodbye): return "hub-goodbye"
    case .hub(.refused): return "hub-refused"
    case .hub: return "hub-ended"
    }
  }
}

/// A reflection of it shows nothing: its calls hold passes.
extension DoorbellCalls: CustomReflectable {
  public var customMirror: Mirror { Mirror(self, children: []) }
}
