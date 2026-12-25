import Foundation

/// Hands one batch of positions to the system, which sends it when there is a network, also while the app is suspended
/// or gone (planning#1317).
///
/// It judges nothing. What the hub answered is stored as it came, and the app's own code reads it when it next runs:
/// the system may start the app only for this, for a moment, without that code.
///
/// Everything here runs on `queue`, the delegate calls too.
final class TrailUploader: NSObject, URLSessionDataDelegate {
  typealias MakeConfiguration = (_ seconds: Double) -> URLSessionConfiguration
  typealias MakeRequest = (_ url: String, _ token: String) -> URLRequest?

  static let shared = TrailUploader(
    directory: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("dominevo.trail-upload", isDirectory: true))

  /// The most the handler of the system waits for the events it announced.
  private static let eventsLimit: TimeInterval = 20
  /// The most a session may take to close; it has nothing to send any more.
  private static let closeLimit: TimeInterval = 3
  /// An upload that just ended is no task any more, but its answer may still be on its way to the delegate.
  private static let answerGrace: TimeInterval = 0.5

  private let queue = DispatchQueue(label: "dominevo.trail-upload")
  private lazy var delegateQueue: OperationQueue = {
    let operations = OperationQueue()
    operations.maxConcurrentOperationCount = 1
    operations.underlyingQueue = queue
    return operations
  }()
  private let ledger: UploadLedger
  private let makeConfiguration: MakeConfiguration
  private let makeRequest: MakeRequest
  private let events = UploadSessionEvents(identifier: UploadTransfer.sessionIdentifier)
  private var session: URLSession?
  private var answers: [Int: Data] = [:]
  /// What waits for the session to close; it hears whether it did.
  private var closing: [(Bool) -> Void] = []
  /// Noted, but its task is not made yet.
  private var starting: String?

  /// The two factories are replaced only by tests, where the system has no session in the background to give.
  init(
    directory: URL,
    makeConfiguration: @escaping MakeConfiguration = UploadTransfer.configuration,
    makeRequest: @escaping MakeRequest = UploadTransfer.request
  ) {
    ledger = UploadLedger(directory: directory)
    self.makeConfiguration = makeConfiguration
    self.makeRequest = makeRequest
    super.init()
  }

  // MARK: the app starts

  /// Puts right whatever the last run left. Nothing left = no session is made.
  func resume() {
    queue.async {
      guard !self.ledger.isEmpty else { return }
      self.reconcile()
    }
  }

  func handleEvents(identifier: String, completion: @escaping () -> Void) {
    guard let ticket = events.handle(identifier, completion: completion) else { return }
    // Made again, the session delivers what happened while the app was gone.
    queue.async { _ = self.openSession() }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.eventsLimit) { self.events.expire(ticket) }
  }

  // MARK: what the app asks for

  /// false = not begun, and nothing is left of it.
  func start(uploadId: String, hubId: String, url: String, token: String, body: String, seconds: Double, completion: @escaping (Bool) -> Void) {
    queue.async {
      guard self.starting == nil,
        let request = self.makeRequest(url, token),
        let lifetime = UploadTransfer.lifetime(seconds: seconds),
        let file = try? self.ledger.begin(uploadId: uploadId, hubId: hubId, body: Data(body.utf8), seconds: lifetime)
      else { return completion(false) }
      self.starting = uploadId
      // The limit belongs to the session, so each upload gets its own.
      self.closeSession { closed in
        self.starting = nil
        guard closed, let entry = try? self.ledger.entry(), entry.uploadId == uploadId, entry.state == .queued else {
          try? self.ledger.remove()
          return completion(false)
        }
        let task = self.openSession(seconds: lifetime).uploadTask(with: request, fromFile: file)
        task.taskDescription = uploadId
        task.resume()
        self.log("handed over")
        completion(true)
      }
    }
  }

  /// The upload as far as it is known; nil = there is none. Throws while the phone cannot say.
  func read(completion: @escaping (Result<UploadEntry?, Error>) -> Void) {
    queue.async {
      do {
        guard let entry = try self.ledger.entry(), entry.state == .queued, entry.uploadId != self.starting else {
          return completion(Result { try self.ledger.entry() })
        }
        self.reconcile { completion(Result { try self.ledger.entry() }) }
      } catch {
        completion(.failure(error))
      }
    }
  }

  /// Ends the upload for `hubId`, whatever became of it, and deletes everything about it. Calls back when it is gone.
  func cancel(hubId: String, completion: @escaping (Error?) -> Void) {
    queue.async {
      // Noted first: an app that ends here finishes it at the next launch.
      let noted = Result { try self.ledger.markCancelled(hubId: hubId) }
      if case .success(false) = noted { return completion(nil) }
      // Also when it could not be noted: stopping an upload loses nothing, the positions are in the trail.
      self.openSession().getAllTasks { tasks in
        self.queue.async {
          tasks.forEach { $0.cancel() }
          self.closeSession { _ in
            completion(Self.failure { _ = try noted.get(); try self.ledger.remove() })
          }
        }
      }
    }
  }

  // MARK: the session

  private func openSession(seconds: Double? = nil) -> URLSession {
    if let session { return session }
    let kept = (try? ledger.entry())??.seconds
    let config = makeConfiguration(seconds ?? kept ?? UploadTransfer.maxSeconds)
    let made = URLSession(configuration: config, delegate: self, delegateQueue: delegateQueue)
    session = made
    return made
  }

  /// Cancels what it still has and waits until it is closed: two sessions of one name must never live together.
  private func closeSession(_ then: @escaping (Bool) -> Void) {
    guard let session else { return then(true) }
    closing.append(then)
    guard closing.count == 1 else { return }
    session.invalidateAndCancel()
    queue.asyncAfter(deadline: .now() + Self.closeLimit) { self.didClose(session, false) }
  }

  private func didClose(_ closed: URLSession, _ inTime: Bool) {
    guard closed === session else { return }
    session = nil
    answers = [:]
    let waiting = closing
    closing = []
    for then in waiting { then(inTime) }
  }

  /// Compares the note with the tasks the system has. One that says "queued" without a task is given a moment first.
  private func reconcile(_ done: @escaping () -> Void = {}) {
    openSession().getAllTasks { tasks in
      self.queue.async {
        let ids = tasks.compactMap(\.taskDescription)
        let noted = (try? self.ledger.entry()) ?? nil
        let missing = noted?.state == .queued && !ids.contains(noted?.uploadId ?? "")
        self.queue.asyncAfter(deadline: .now() + (missing ? Self.answerGrace : 0)) {
          if self.starting == nil, let unwanted = try? self.ledger.reconcile(taskIds: ids) {
            for task in tasks where task.taskDescription.map(unwanted.contains) ?? true { task.cancel() }
          }
          done()
        }
      }
    }
  }

  // MARK: URLSessionDataDelegate

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    let had = answers[dataTask.taskIdentifier] ?? Data()
    // One byte over the limit says that it is over; the rest is not wanted.
    guard had.count <= UploadLedger.maxAnswerBytes else { return }
    answers[dataTask.taskIdentifier] = had + data.prefix(UploadLedger.maxAnswerBytes + 1 - had.count)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    let answer = answers.removeValue(forKey: task.taskIdentifier)
    guard let uploadId = task.taskDescription else { return }
    let status = error == nil ? (task.response as? HTTPURLResponse)?.statusCode : nil
    do {
      let kept = try ledger.finish(uploadId: uploadId, status: status, answer: answer, at: Date().timeIntervalSince1970 * 1000)
      log(kept ? "ended status=\(status.map(String.init) ?? "none")" : "ended, not wanted any more")
    } catch {
      // It stays "queued" without a task, and is dropped as such: the positions go again.
      log("ended, and its answer could not be stored")
    }
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    DispatchQueue.main.async { self.events.finish() }
  }

  func urlSession(_ session: URLSession, didBecomeInvalidWithError error: Error?) {
    didClose(session, true)
  }

  private static func failure(_ run: () throws -> Void) -> Error? {
    do {
      try run()
      return nil
    } catch {
      return error
    }
  }

  /// What happened, never an id, an address, a token or a position.
  private func log(_ event: String) {
    NSLog("%@", "[trail-upload] \(event)")
  }
}
