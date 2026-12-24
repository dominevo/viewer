import Foundation

/// Sends what the queue holds (planning#1504), one POST per delivery and at most ten answers in each, and applies the
/// hub's word to every file: `saved`, `already` and `refused` remove it, a 404 / 400 / 413 removes the whole batch, and
/// a 503, a 429, no network or a 401 leaves it for the next pass. Both the content extension and the app run one; a
/// file two of them send is `saved` for one and `already` for the other, which is the same end.
///
/// A log line says how many answers went and what came back, by status word. Never a step, a choice, a host or a credential.
public final class AskAnswerSender {
  public typealias Log = (String, [String: Any]) -> Void

  /// One POST and what it meant.
  public struct Report: Equatable {
    public let slot: String
    public let delivery: String
    public let outcome: AskAnswersClient.PostOutcome
  }

  private let queue: AskAnswerQueue?
  private let transport: CameraControls.Transport
  private let credentials: (String) -> ApiCredentials?
  private let onCredentialRefused: (String) -> CredentialRefusedHandler?
  private let log: Log
  private let now: () -> Date

  /// `credentials` and `onCredentialRefused` take a slot id: the queue holds answers of every paired hub.
  public init(
    queue: AskAnswerQueue?, transport: CameraControls.Transport, credentials: @escaping (String) -> ApiCredentials?,
    onCredentialRefused: @escaping (String) -> CredentialRefusedHandler? = { _ in nil }, log: @escaping Log,
    now: @escaping () -> Date = Date.init
  ) {
    self.queue = queue
    self.transport = transport
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    self.log = log
    self.now = now
  }

  /// Sends everything held, batch after batch, and answers once with every POST's report. A slot without a usable
  /// credential is skipped (its answers stay for the app, which can renew it).
  public func flush(completion: @escaping ([Report]) -> Void) {
    guard let queue else { return completion([]) }
    var batches: [[AskAnswerQueue.Entry]] = []
    let groups = Dictionary(grouping: queue.entries(now: now())) { "\($0.slot)/\($0.delivery)" }
    for key in groups.keys.sorted() {
      let entries = groups[key] ?? []
      for start in stride(from: 0, to: entries.count, by: AskAnswersClient.maxAnswersPerPost) {
        batches.append(Array(entries[start..<min(start + AskAnswersClient.maxAnswersPerPost, entries.count)]))
      }
    }
    run(batches[...], reports: [], completion: completion)
  }

  private func run(_ batches: ArraySlice<[AskAnswerQueue.Entry]>, reports: [Report], completion: @escaping ([Report]) -> Void) {
    guard let batch = batches.first, let head = batch.first else { return completion(reports) }
    post(slot: head.slot, delivery: head.delivery, answers: batch.map(\.answer)) { [self] outcome in
      apply(outcome, to: batch)
      run(batches.dropFirst(), reports: reports + [Report(slot: head.slot, delivery: head.delivery, outcome: outcome)], completion: completion)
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

extension AskAnswerSender {
  /// The sender the app runs at start: the queue of the app group, each answer under the stored credential of the slot
  /// that received its notification. It sends what a content extension that was closed mid-way, or was offline, left.
  public static func stored(config: PushKitConfig, log: PushKitLog) -> AskAnswerSender {
    AskAnswerSender(
      queue: AskAnswerQueue(appGroup: config.appGroup), transport: URLSessionControlsTransport(),
      credentials: { ApiCredentials.stored(config: config, slot: PushSlot(id: $0)) },
      onCredentialRefused: { RegistrationStore(config: config, slot: PushSlot(id: $0)).credentialRefused() },
      log: { message, fields in log.info(message, fields) })
  }
}

/// The answer block of the notification on screen (planning#1504). It owns the `AskState`: nil until there is a block
/// to draw, so a content that asks nothing, and a notification that was replaced, draw nothing.
///
/// Opening: what this phone still holds unsent for the delivery is applied, then the hub's state is read. The block is
/// drawn when that read answers, or after `restoreDeadline` without it (fresh, and answering works); a state that
/// arrives later is still applied, but never moves a person who already answered. Without a credential the block opens
/// fresh at once and its answers wait in the queue for the app.
///
/// Answering: the answer is written to the queue first, then the queue is sent. One request at a time: an answer given
/// while one is in flight goes right after it. `already` puts the choice that stands on screen in place of the tapped one.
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

  private var generation = StaleGuard()
  private var pending: AskState?
  private var slot = ""
  private var delivery = ""
  private var sending = false
  private var sendAgain = false

  public private(set) var state: AskState?
  /// The state changed (the block opened, an answer was marked, the step moved): the layout may have.
  public var onChange: (() -> Void)?

  public init(
    queue: AskAnswerQueue?, transport: CameraControls.Transport, credentials: @escaping (String) -> ApiCredentials?,
    onCredentialRefused: @escaping (String) -> CredentialRefusedHandler? = { _ in nil }, log: @escaping AskAnswerSender.Log,
    now: @escaping () -> Date = Date.init,
    onMain: @escaping (@escaping () -> Void) -> Void = { DispatchQueue.main.async(execute: $0) },
    after: @escaping (TimeInterval, @escaping () -> Void) -> Void = { delay, work in
      DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }
  ) {
    self.queue = queue
    self.transport = transport
    self.credentials = credentials
    self.onCredentialRefused = onCredentialRefused
    self.log = log
    self.now = now
    self.onMain = onMain
    self.after = after
    sender = AskAnswerSender(
      queue: queue, transport: transport, credentials: credentials, onCredentialRefused: onCredentialRefused, log: log, now: now)
  }

  /// A content came up. nil `block` (or a reference that names no delivery) draws nothing and asks nothing.
  public func start(block: AskBlock?, contentPath: String?, slot: PushSlot) {
    replaced()
    guard let block, let delivery = contentPath.flatMap(AskAnswersClient.delivery(ofContentPath:)) else { return }
    self.slot = slot.id
    self.delivery = delivery
    let held = queue?.answers(slot: slot.id, delivery: delivery, now: now()) ?? []
    let fresh = AskState(block: block).restoring(held.map { AskState.Made(step: $0.step, choice: $0.choice) })
    guard let credentials = credentials(slot.id), !credentials.isExpired(at: now()) else {
      return open(fresh, source: "no-credentials", restored: held.count)
    }
    pending = fresh
    let token = generation.current
    after(Self.restoreDeadline) { [weak self] in
      guard let self, self.generation.isCurrent(token), let waiting = self.pending else { return }
      self.open(waiting, source: "deadline", restored: held.count)
    }
    AskAnswersClient.loadState(
      delivery: delivery, credentials: credentials, transport: transport, onCredentialRefused: onCredentialRefused(slot.id)
    ) { [weak self] answers, reason in
      self?.onMain {
        guard let self, self.generation.isCurrent(token) else { return }
        let made = (answers ?? []).map { AskState.Made(step: $0.step, choice: $0.choice) }
        if let waiting = self.pending {
          self.open(waiting.restoring(made), source: answers == nil ? reason : "hub", restored: held.count + made.count)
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
    state = nil
    slot = ""
    delivery = ""
    sendAgain = false
  }

  public func choose(_ choice: String) {
    guard let current = state else { return }
    let chosen = current.choosing(choice)
    guard let made = chosen.answer else { return }
    let answer = AskAnswer(step: made.step, choice: made.choice, at: Int64((now().timeIntervalSince1970 * 1000).rounded()))
    set(chosen.state)
    if queue?.enqueue(slot: slot, delivery: delivery, answer: answer, now: now()) == true {
      send()
    } else {
      // Nowhere to hold it (no container, a failed write): it is still sent, once.
      log("ask answer not queued", ["delivery": delivery])
      let token = generation.current
      sender.post(slot: slot, delivery: delivery, answers: [answer]) { [weak self] outcome in
        self?.onMain { self?.apply(outcome, delivery: answer, token: token) }
      }
    }
  }

  public func advance() {
    guard let current = state else { return }
    let next = current.advancing()
    if next != current { set(next) }
  }

  /// Sends whatever any notification left in the queue; called when the extension comes up.
  public func flushAll() { send() }

  // MARK: private

  private func open(_ opened: AskState, source: String, restored: Int) {
    pending = nil
    log("ask ready", ["delivery": delivery, "steps": opened.block.steps.count, "restored": restored, "state": source])
    set(opened)
    send()
  }

  private func set(_ next: AskState) {
    state = next
    onChange?()
  }

  /// One pass over the queue at a time; a pass asked for meanwhile runs right after.
  private func send() {
    guard queue != nil else { return }
    guard !sending else {
      sendAgain = true
      return
    }
    sending = true
    sendAgain = false
    let token = generation.current
    let shownDelivery = delivery
    let shownSlot = slot
    sender.flush { [weak self] reports in
      self?.onMain {
        guard let self else { return }
        self.sending = false
        if self.generation.isCurrent(token) {
          for report in reports where report.slot == shownSlot && report.delivery == shownDelivery { self.mark(report.outcome) }
        }
        if self.sendAgain { self.send() }
      }
    }
  }

  private func apply(_ outcome: AskAnswersClient.PostOutcome, delivery answer: AskAnswer, token: Int) {
    guard generation.isCurrent(token) else { return }
    mark(outcome)
  }

  /// `already` names the choice that stands: that one is shown.
  private func mark(_ outcome: AskAnswersClient.PostOutcome) {
    guard case .results(let results) = outcome, var next = state else { return }
    for result in results {
      if case .already(let choice?) = result.status { next = next.standing(step: result.step, choice: choice) }
    }
    if next != state { set(next) }
  }
}
