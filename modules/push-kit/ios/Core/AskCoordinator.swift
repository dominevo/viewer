import Foundation

/// Sends what the queue holds (planning#1504), one POST per delivery and at most ten answers in each, and applies the
/// hub's word to every file: `saved`, `already` and `refused` remove it, the route's own 404, a 400 or a 413 removes the
/// whole batch, and a 503, a 429, no network, a 401 or a foreign 404 leaves it for the next pass. Both the content
/// extension and the app run one; a file two of them send is `saved` for one and `already` for the other, the same end.
///
/// One pass at a time in a process: a pass asked for while one runs is run once after it, covering everything that
/// was asked meanwhile. The queue's files are read on `io`, never on the caller's thread.
///
/// A log line says how many answers went and what came back, by status word. Never a step, a choice, a host or a credential.
public final class AskAnswerSender {
  public typealias Log = (String, [String: Any]) -> Void
  public typealias Executor = (@escaping () -> Void) -> Void

  /// One delivery of one paired hub.
  public struct Target: Equatable, Hashable, Sendable {
    public let slot: String
    public let delivery: String
    public init(slot: String, delivery: String) {
      self.slot = slot
      self.delivery = delivery
    }
  }

  /// What one pass sends.
  public enum Scope: Equatable, Sendable {
    /// Everything held; the answers of `first` go before the rest.
    case everything(first: Target?)
    /// Only the answers of one delivery: what a tap asks for.
    case delivery(Target)

    /// The one pass that covers both.
    func merged(with other: Scope) -> Scope {
      switch (self, other) {
      case (.delivery(let mine), .delivery(let theirs)): return mine == theirs ? self : .everything(first: theirs)
      case (.everything(let first), .delivery(let target)), (.delivery(let target), .everything(let first)):
        return .everything(first: first ?? target)
      case (.everything(let mine), .everything(let theirs)): return .everything(first: theirs ?? mine)
      }
    }
  }

  /// One POST and what it meant.
  public struct Report: Equatable {
    public let slot: String
    public let delivery: String
    public let outcome: AskAnswersClient.PostOutcome
  }

  /// The queue's own thread: its files are read and written one at a time, in the order asked.
  public static let storage: Executor = {
    let queue = DispatchQueue(label: "push-kit.ask-answers", qos: .userInitiated)
    return { queue.async(execute: $0) }
  }()

  private typealias Completion = ([Report]) -> Void

  private let queue: AskAnswerQueue?
  private let transport: CameraControls.Transport
  private let credentials: (String) -> ApiCredentials?
  private let onCredentialRefused: (String) -> CredentialRefusedHandler?
  private let log: Log
  private let now: () -> Date
  private let io: Executor

  private let lock = NSLock()
  private var running = false
  private var waiting: (scope: Scope, completions: [Completion])?

  /// `credentials` and `onCredentialRefused` take a slot id: the queue holds answers of every paired hub.
  public init(
    queue: AskAnswerQueue?, transport: CameraControls.Transport, credentials: @escaping (String) -> ApiCredentials?,
    onCredentialRefused: @escaping (String) -> CredentialRefusedHandler? = { _ in nil }, log: @escaping Log,
    now: @escaping () -> Date = Date.init, io: @escaping Executor = AskAnswerSender.storage
  ) {
    self.queue = queue
    self.transport = transport
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    self.log = log
    self.now = now
    self.io = io
  }

  /// Sends what `scope` names, batch after batch, and answers once with every POST's report (on the thread the last
  /// one came back on). A slot without a usable credential is skipped: its answers stay in the queue, and the app sends
  /// them when it stores a credential for that slot or comes to the foreground.
  public func flush(_ scope: Scope = .everything(first: nil), completion: @escaping ([Report]) -> Void = { _ in }) {
    guard queue != nil else { return completion([]) }
    lock.lock()
    if running {
      waiting = (waiting.map { $0.scope.merged(with: scope) } ?? scope, (waiting?.completions ?? []) + [completion])
      lock.unlock()
      return
    }
    running = true
    lock.unlock()
    pass(scope, completions: [completion])
  }

  private func pass(_ scope: Scope, completions: [Completion]) {
    io { [self] in
      run(batches(for: scope)[...], reports: []) { [self] reports in
        completions.forEach { $0(reports) }
        lock.lock()
        let next = waiting
        waiting = nil
        if next == nil { running = false }
        lock.unlock()
        if let next { pass(next.scope, completions: next.completions) }
      }
    }
  }

  /// The POSTs of one pass, in order: the delivery named first, then the others; ten answers at most in each.
  private func batches(for scope: Scope) -> [[AskAnswerQueue.Entry]] {
    guard let queue else { return [] }
    var entries = queue.entries(now: now())
    var first: Target?
    switch scope {
    case .delivery(let target):
      entries = entries.filter { $0.slot == target.slot && $0.delivery == target.delivery }
    case .everything(let target): first = target
    }
    let groups = Dictionary(grouping: entries) { Target(slot: $0.slot, delivery: $0.delivery) }
    let order = groups.keys.sorted { ($0 != first ? 1 : 0, $0.slot, $0.delivery) < ($1 != first ? 1 : 0, $1.slot, $1.delivery) }
    return order.flatMap { target -> [[AskAnswerQueue.Entry]] in
      let held = groups[target] ?? []
      return stride(from: 0, to: held.count, by: AskAnswersClient.maxAnswersPerPost).map {
        Array(held[$0..<min($0 + AskAnswersClient.maxAnswersPerPost, held.count)])
      }
    }
  }

  private func run(_ batches: ArraySlice<[AskAnswerQueue.Entry]>, reports: [Report], completion: @escaping Completion) {
    guard let batch = batches.first, let head = batch.first else { return completion(reports) }
    post(slot: head.slot, delivery: head.delivery, answers: batch.map(\.answer)) { [self] outcome in
      io { [self] in
        apply(outcome, to: batch)
        run(batches.dropFirst(), reports: reports + [Report(slot: head.slot, delivery: head.delivery, outcome: outcome)], completion: completion)
      }
    }
  }

  /// One POST of answers that may or may not be in the queue (an answer the queue could not hold is still sent once).
  public func post(slot: String, delivery: String, answers: [AskAnswer], completion: @escaping (AskAnswersClient.PostOutcome) -> Void) {
    guard let credentials = credentials(slot), !credentials.isExpired(at: now()) else {
      log("ask answers kept", ["delivery": delivery, "count": answers.count, "reason": "no-credentials"])
      return completion(.kept("no-credentials"))
    }
    AskAnswersClient.post(
      delivery: delivery, answers: answers, credentials: credentials, transport: transport,
      onCredentialRefused: onCredentialRefused(slot)
    ) { [log] outcome in
      log("ask answers sent", Self.fields(of: outcome, delivery: delivery, count: answers.count))
      completion(outcome)
    }
  }

  private func apply(_ outcome: AskAnswersClient.PostOutcome, to batch: [AskAnswerQueue.Entry]) {
    switch outcome {
    case .kept: return
    case .dropped: batch.forEach { queue?.remove($0) }
    case .results(let results):
      let answered = Set(results.map(\.step))
      batch.filter { answered.contains($0.answer.step) }.forEach { queue?.remove($0) }
    }
  }

  private static func fields(of outcome: AskAnswersClient.PostOutcome, delivery: String, count: Int) -> [String: Any] {
    var fields: [String: Any] = ["delivery": delivery, "count": count]
    switch outcome {
    case .kept(let reason):
      fields["outcome"] = "kept"
      fields["reason"] = reason
    case .dropped(let reason):
      fields["outcome"] = "dropped"
      fields["reason"] = reason
    case .results(let results):
      fields["outcome"] = "results"
      fields["saved"] = results.filter { $0.status == .saved }.count
      fields["refused"] = results.filter { $0.status == .refused }.count
      fields["already"] = results.count - results.filter { $0.status == .saved || $0.status == .refused }.count
    }
    return fields
  }
}

/// Where a process finds the queue and each slot's credential (planning#1504): the app group and the keychain the
/// extensions and the app share.
public enum AskStoredAccess {
  public static func queue(config: PushKitConfig, log: PushKitLog) -> AskAnswerQueue? {
    AskAnswerQueue(appGroup: config.appGroup, log: { message, fields in log.info(message, fields) })
  }

  public static func credentials(config: PushKitConfig) -> (String) -> ApiCredentials? {
    { ApiCredentials.stored(config: config, slot: PushSlot(id: $0)) }
  }

  public static func onCredentialRefused(config: PushKitConfig) -> (String) -> CredentialRefusedHandler? {
    { RegistrationStore(config: config, slot: PushSlot(id: $0)).credentialRefused() }
  }
}

extension AskAnswerSender {
  /// The sender the app keeps for its whole life: it sends what a content extension that was closed mid-way, was
  /// offline or held no usable credential left behind. One instance per process, so its passes never overlap.
  public static func stored(config: PushKitConfig, log: PushKitLog) -> AskAnswerSender {
    AskAnswerSender(
      queue: AskStoredAccess.queue(config: config, log: log), transport: URLSessionControlsTransport(),
      credentials: AskStoredAccess.credentials(config: config),
      onCredentialRefused: AskStoredAccess.onCredentialRefused(config: config),
      log: { message, fields in log.info(message, fields) })
  }
}

/// The answer block of the notification on screen (planning#1504). It owns the `AskState`: nil until there is a block
/// to draw, so a content that asks nothing, and a notification that was replaced, draw nothing.
///
/// Opening: what this phone still holds unsent for the delivery is applied, then the hub's state is read. The block is
/// drawn when that read answers, or after `restoreDeadline` without it (fresh, and answering works); a state that
/// arrives later is still applied, but never moves a person who already answered. A hub that says the delivery is over
/// (404 `unknown` or `expired`) closes the block, whenever that word arrives: no answer would be taken any more. Meanwhile `reserving` is the block
/// as it would open fresh, for the view to hold its place. Without a credential the block opens fresh at once and its
/// answers wait in the queue: the app sends them when it stores a credential for the slot or comes to the foreground.
///
/// Answering: the state is marked at once (a second tap finds the step answered), the answer is written to the queue
/// before the tap returns, then the queue's answers of THIS delivery are sent. Other deliveries' leftovers go when the block opens, this
/// delivery first. `already` puts the choice that stands on screen in place of the tapped one.
///
/// The state is touched on the main thread only. The queue's folder is read only on `io`; the one thing done to it on
/// the main thread is the tap's own file, written whole. A pass belongs to the sender, which keeps itself alive until
/// it ends: releasing the coordinator skips the marking, never the POST.
public final class AskCoordinator {
  /// How long the block waits for the hub's state before it opens fresh.
  public static let restoreDeadline: TimeInterval = 1.5

  private let queue: AskAnswerQueue?
  private let sender: AskAnswerSender
  private let transport: CameraControls.Transport
  private let credentials: (String) -> ApiCredentials?
  private let onCredentialRefused: (String) -> CredentialRefusedHandler?
  private let log: AskAnswerSender.Log
  private let now: () -> Date
  private let onMain: (@escaping () -> Void) -> Void
  private let after: (TimeInterval, @escaping () -> Void) -> Void
  private let io: AskAnswerSender.Executor

  private var generation = StaleGuard()
  private var pending: AskState?
  private var target = AskAnswerSender.Target(slot: "", delivery: "")

  public private(set) var state: AskState?
  /// The block as it opens fresh, from `start` until `state` is there: what the view measures to hold the block's place
  /// while the state is read. nil when nothing is on its way.
  public private(set) var reserving: AskState?
  /// The state changed (the block opened, an answer was marked, the step moved): the layout may have.
  public var onChange: (() -> Void)?

  public init(
    queue: AskAnswerQueue?, transport: CameraControls.Transport, credentials: @escaping (String) -> ApiCredentials?,
    onCredentialRefused: @escaping (String) -> CredentialRefusedHandler? = { _ in nil }, log: @escaping AskAnswerSender.Log,
    now: @escaping () -> Date = Date.init,
    onMain: @escaping (@escaping () -> Void) -> Void = { DispatchQueue.main.async(execute: $0) },
    after: @escaping (TimeInterval, @escaping () -> Void) -> Void = { delay, work in
      DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }, io: @escaping AskAnswerSender.Executor = AskAnswerSender.storage
  ) {
    self.queue = queue
    self.transport = transport
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    self.log = log
    self.now = now
    self.onMain = onMain
    self.after = after
    self.io = io
    sender = AskAnswerSender(
      queue: queue, transport: transport, credentials: credentials, onCredentialRefused: onCredentialRefused, log: log, now: now, io: io)
  }

  /// A content came up. nil `block` (or a reference that names no delivery) draws nothing and asks nothing.
  public func start(block: AskBlock?, contentPath: String?, slot: PushSlot) {
    replaced()
    guard let block, let delivery = contentPath.flatMap(AskAnswersClient.delivery(ofContentPath:)) else { return }
    let target = AskAnswerSender.Target(slot: slot.id, delivery: delivery)
    self.target = target
    reserving = AskState(block: block)
    let token = generation.current
    let moment = now()
    io { [weak self, queue] in
      let held = queue?.answers(slot: target.slot, delivery: target.delivery, now: moment) ?? []
      self?.onMain {
        guard let self, self.generation.isCurrent(token) else { return }
        self.read(AskState(block: block).restoring(held.map { AskState.Made(step: $0.step, choice: $0.choice) }), held: held.count, token: token)
      }
    }
  }

  /// The second half of `start`, with what this phone still held: the hub's state is asked for, under the deadline.
  private func read(_ fresh: AskState, held: Int, token: Int) {
    guard let credentials = credentials(target.slot), !credentials.isExpired(at: now()) else {
      return open(fresh, source: "no-credentials", restored: held)
    }
    pending = fresh
    after(Self.restoreDeadline) { [weak self] in
      guard let self, self.generation.isCurrent(token), let waiting = self.pending else { return }
      self.open(waiting, source: "deadline", restored: held)
    }
    AskAnswersClient.loadState(
      delivery: target.delivery, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused(target.slot)
    ) { [weak self] answers, reason in
      self?.onMain {
        guard let self, self.generation.isCurrent(token) else { return }
        if answers == nil, AskAnswersClient.isGone(reason) { return self.close(reason: reason) }
        let made = (answers ?? []).map { AskState.Made(step: $0.step, choice: $0.choice) }
        if let waiting = self.pending {
          self.open(waiting.restoring(made), source: answers == nil ? reason : "hub", restored: held + made.count)
        } else if let shown = self.state, !made.isEmpty {
          self.set(shown.restoring(made))
        }
      }
    }
  }

  /// The notification on screen was replaced or went away: nothing in flight may draw or mark any more.
  public func replaced() {
    generation.advance()
    pending = nil
    reserving = nil
    state = nil
    target = AskAnswerSender.Target(slot: "", delivery: "")
  }

  public func choose(_ choice: String) {
    guard let current = state else { return }
    let chosen = current.choosing(choice)
    guard let made = chosen.answer else { return }
    let moment = now()
    let answer = AskAnswer(step: made.step, choice: made.choice, at: Int64((moment.timeIntervalSince1970 * 1000).rounded()))
    set(chosen.state)
    // Written here, before this call returns: the system may end the extension the moment the notification is put
    // away, and an answer shown as marked must already be on disk. It is one small file and no folder is read; the
    // bounds are applied by the pass that follows, on the queue's own thread.
    if queue?.enqueue(slot: target.slot, delivery: target.delivery, answer: answer, now: moment, prune: false) == true {
      send(.delivery(target), shown: target, token: generation.current)
    } else {
      // Nowhere to hold it (no container, a failed write): it is still sent, once.
      log("ask answer not queued", ["delivery": target.delivery])
      let token = generation.current
      sender.post(slot: target.slot, delivery: target.delivery, answers: [answer]) { [weak self, onMain] outcome in
        onMain { self?.mark(outcome, token: token) }
      }
    }
  }

  public func advance() {
    guard let current = state else { return }
    let next = current.advancing()
    if next != current { set(next) }
  }

  /// Sends whatever any notification left in the queue; called when the extension comes up.
  public func flushAll() { send(.everything(first: nil), shown: target, token: generation.current) }

  // MARK: private

  private func open(_ opened: AskState, source: String, restored: Int) {
    pending = nil
    reserving = nil
    log("ask ready", ["delivery": target.delivery, "steps": opened.block.steps.count, "restored": restored, "state": source])
    set(opened)
    // This delivery's own leftovers first, then every other one's.
    send(.everything(first: target), shown: target, token: generation.current)
  }

  /// The delivery is over on the hub: nothing is drawn, no place is held, and nothing in flight may bring the block back.
  private func close(reason: String) {
    generation.advance()
    pending = nil
    reserving = nil
    state = nil
    log("ask closed", ["delivery": target.delivery, "reason": reason])
    onChange?()
  }

  private func set(_ next: AskState) {
    state = next
    onChange?()
  }

  /// One pass of the sender; what it reports about the delivery on screen is marked, if that is still on screen.
  private func send(_ scope: AskAnswerSender.Scope, shown: AskAnswerSender.Target, token: Int) {
    sender.flush(scope) { [weak self, onMain] reports in
      onMain {
        for report in reports where report.slot == shown.slot && report.delivery == shown.delivery {
          self?.mark(report.outcome, token: token)
        }
      }
    }
  }

  /// `already` names the choice that stands: that one is shown. An answer dropped because the delivery is over on the hub
  /// closes the block, as the state read does.
  private func mark(_ outcome: AskAnswersClient.PostOutcome, token: Int) {
    guard generation.isCurrent(token), var next = state else { return }
    if case .dropped(let reason) = outcome, AskAnswersClient.isGone(reason) { return close(reason: reason) }
    guard case .results(let results) = outcome else { return }
    for result in results {
      if case .already(let choice?) = result.status { next = next.standing(step: result.step, choice: choice) }
    }
    if next != state { set(next) }
  }
}
