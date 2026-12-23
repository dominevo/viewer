import Foundation

/// One JavaScript side, as the registry sees it: the runs it started end when it is closed, and it starts none
/// afterwards. The module makes one per instance and closes it when it is destroyed.
public final class AppleAiRunOwner: @unchecked Sendable {
  /// Read and written only under the registry's lock.
  fileprivate var closed = false

  public init() {}
}

/// The runs that are going, by the id JavaScript gave them, so a cancel finds its run.
///
/// The task is created and stored under one lock: a cancel can never arrive in between and miss it. A cancel that
/// arrives BEFORE its run (the bridge does not promise the order of two calls) is remembered, and that run then
/// answers `cancelled` without starting.
///
/// The same holds for the end of a JavaScript side. A run it dispatched just before it was torn down may reach
/// `run` only AFTER `close`: nobody is left to hear its answer or to cancel it by id, so it answers `cancelled`
/// without starting. The flag is the owner's, not the registry's: the registry outlives a reload, and the next
/// JavaScript side comes with an owner of its own.
public final class AppleAiRunRegistry: @unchecked Sendable {
  private struct Live {
    let task: Task<AppleAiOutcome, Never>
    let owner: AppleAiRunOwner?
  }

  private let lock = NSLock()
  private var tasks: [String: Live] = [:]
  private var cancelledEarly: [String] = []
  /// A cancel for a run that never comes must not stay forever.
  private static let rememberedCancels = 32

  public init() {}

  public func run(
    id: String, owner: AppleAiRunOwner? = nil, _ operation: @escaping @Sendable () async -> AppleAiOutcome
  ) async -> AppleAiOutcome {
    switch start(id: id, owner: owner, operation) {
    case .refused(let code):
      return .failed(code)
    case .started(let task):
      let outcome = await task.value
      finish(id: id)
      return outcome
    }
  }

  private func finish(id: String) {
    lock.lock()
    tasks[id] = nil
    lock.unlock()
  }

  private enum Start {
    case started(Task<AppleAiOutcome, Never>)
    case refused(AppleAiFailureCode)
  }

  private func start(
    id: String, owner: AppleAiRunOwner?, _ operation: @escaping @Sendable () async -> AppleAiOutcome
  ) -> Start {
    lock.lock()
    defer { lock.unlock() }
    // Registered after its side was closed: cancelled at once, the operation never starts.
    if owner?.closed == true { return .refused(.cancelled) }
    if let early = cancelledEarly.firstIndex(of: id) {
      cancelledEarly.remove(at: early)
      return .refused(.cancelled)
    }
    // Two runs under one id could not be told apart by a cancel. The first one keeps its entry.
    if tasks[id] != nil { return .refused(.badRequest) }
    let task = Task { await operation() }
    tasks[id] = Live(task: task, owner: owner)
    return .started(task)
  }

  public func cancel(id: String) {
    lock.lock()
    let task = tasks[id]?.task
    if task == nil {
      cancelledEarly.append(id)
      if cancelledEarly.count > Self.rememberedCancels { cancelledEarly.removeFirst() }
    }
    lock.unlock()
    task?.cancel()
  }

  /// The JavaScript side behind `owner` is gone: its live runs end, and a run of it that registers from now on is
  /// refused. The flag and the list are read under one lock, so no run of that side falls between the two.
  public func close(_ owner: AppleAiRunOwner) {
    lock.lock()
    owner.closed = true
    let live = tasks.values.filter { $0.owner === owner }.map(\.task)
    lock.unlock()
    for task in live { task.cancel() }
  }

  /// Ends every run that is going, whoever started it. Remembered early cancels go too.
  public func cancelAll() {
    lock.lock()
    let live = tasks.values.map(\.task)
    cancelledEarly.removeAll()
    lock.unlock()
    for task in live { task.cancel() }
  }

  public var count: Int {
    lock.lock()
    defer { lock.unlock() }
    return tasks.count
  }
}
