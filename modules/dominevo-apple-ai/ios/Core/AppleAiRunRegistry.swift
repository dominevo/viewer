import Foundation

/// The runs that are going, by the id JavaScript gave them, so a cancel finds its run.
///
/// The task is created and stored under one lock: a cancel can never arrive in between and miss it. A cancel that
/// arrives BEFORE its run (the bridge does not promise the order of two calls) is remembered, and that run then
/// answers `cancelled` without starting.
public final class AppleAiRunRegistry: @unchecked Sendable {
  private let lock = NSLock()
  private var tasks: [String: Task<AppleAiOutcome, Never>] = [:]
  private var cancelledEarly: [String] = []
  /// A cancel for a run that never comes must not stay forever.
  private static let rememberedCancels = 32

  public init() {}

  public func run(id: String, _ operation: @escaping @Sendable () async -> AppleAiOutcome) async -> AppleAiOutcome {
    switch start(id: id, operation) {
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

  private func start(id: String, _ operation: @escaping @Sendable () async -> AppleAiOutcome) -> Start {
    lock.lock()
    defer { lock.unlock() }
    if let early = cancelledEarly.firstIndex(of: id) {
      cancelledEarly.remove(at: early)
      return .refused(.cancelled)
    }
    // Two runs under one id could not be told apart by a cancel. The first one keeps its entry.
    if tasks[id] != nil { return .refused(.badRequest) }
    let task = Task { await operation() }
    tasks[id] = task
    return .started(task)
  }

  public func cancel(id: String) {
    lock.lock()
    let task = tasks[id]
    if task == nil {
      cancelledEarly.append(id)
      if cancelledEarly.count > Self.rememberedCancels { cancelledEarly.removeFirst() }
    }
    lock.unlock()
    task?.cancel()
  }

  /// Ends every run that is going. For the moment nobody is left to hear an answer (the JavaScript side was
  /// torn down): a run nobody waits for must not keep the model taken. Remembered early cancels go too.
  public func cancelAll() {
    lock.lock()
    let live = Array(tasks.values)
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
