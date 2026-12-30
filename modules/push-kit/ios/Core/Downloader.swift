import Foundation

enum DownloadError: Error, Equatable {
  case notDownloadable
  /// The hub (or whatever answered) refused: a 404/410 is `gone`, a 401 carries the credential's reason.
  case refused(HubRefusal)
  /// 425: the hub is still making it. Neither the bytes nor a refusal.
  case making(MediaMaking)
  case tooLarge
  case timeout
  case cancelled
  /// The transfer failed below HTTP: the `URLError` code (0 when it was not a `URLError`).
  case network(Int)
  /// The file could not be created, moved or protected after the transfer finished.
  case fileSystem(String)

  /// The precise cause, written to the log as `reason`.
  var reason: String {
    switch self {
    case .notDownloadable: return "not-downloadable"
    case .refused(let refusal): return refusal.logReason
    case .making: return "making"
    case .tooLarge: return "byte-cap-exceeded"
    case .timeout: return "timeout"
    case .cancelled: return "cancelled"
    case .network(let code): return "network-error-\(code)"
    case .fileSystem(let detail): return "file-error: \(detail)"
    }
  }
}

extension DownloadError {
  /// What an answer that is not a 2xx means.
  static func of(response: HTTPURLResponse?, body: Data) -> DownloadError {
    guard let response, response.statusCode == MediaMaking.status else {
      return .refused(HubRefusal.of(status: response?.statusCode ?? 0, body: body))
    }
    return .making(MediaMaking(response: response, body: body))
  }

  /// A 401 the hub answered a download with acts on the slot like any other hub call.
  func reportRefusal(token: String, to handler: CredentialRefusedHandler?) {
    if case .refused(let refusal) = self { refusal.reportRefusal(token: token, to: handler) }
  }
}

struct Downloaded {
  let fileURL: URL
  let mimeType: String?
}

/// One streamed download to disk. The body never sits in memory: the system
/// writes it to a temp file and this class cuts the transfer the moment it
/// passes the cap, so a hostile or huge URL cannot take the extension down.
final class Downloader: NSObject, URLSessionDownloadDelegate {
  private let byteCap: Int
  private let timeout: TimeInterval
  private var session: URLSession?
  private var task: URLSessionDownloadTask?
  private var continuation: CheckedContinuation<Downloaded, Error>?
  private var overCap = false

  init(byteCap: Int, timeout: TimeInterval = 20) {
    self.byteCap = byteCap
    self.timeout = timeout
  }

  /// `request` already carries its Authorization header; a redirect is never followed (the bearer stays on the hub).
  func download(_ request: URLRequest) async throws -> Downloaded {
    guard let url = request.url, AttachmentPolicy.isDownloadable(url) else { throw DownloadError.notDownloadable }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = timeout
    configuration.timeoutIntervalForResource = timeout
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    self.session = session
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        self.continuation = continuation
        let task = session.downloadTask(with: request)
        self.task = task
        task.resume()
      }
    } onCancel: {
      self.task?.cancel()
    }
  }

  private func finish(_ result: Result<Downloaded, Error>) {
    guard let continuation = continuation else { return }
    self.continuation = nil
    session?.invalidateAndCancel()
    continuation.resume(with: result)
  }

  func urlSession(
    _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64,
    totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
  ) {
    let declared = totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : 0
    if totalBytesWritten > Int64(byteCap) || declared > Int64(byteCap) {
      overCap = true
      downloadTask.cancel()
    }
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    let response = downloadTask.response as? HTTPURLResponse
    guard (200..<300).contains(response?.statusCode ?? 0) else {
      // The error body is a few bytes of JSON; only its `reason`, or how long the item is still made, is read.
      let body = (try? FileHandle(forReadingFrom: location).read(upToCount: 4096)) ?? Data()
      return finish(.failure(DownloadError.of(response: response, body: body)))
    }
    // The system deletes `location` when this method returns: move it now.
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(
      "pushkit-\(UUID().uuidString)", isDirectory: true)
    do {
      try FileManager.default.createDirectory(
        at: directory, withIntermediateDirectories: true,
        attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
      let destination = directory.appendingPathComponent("payload")
      try FileManager.default.moveItem(at: location, to: destination)
      try FileManager.default.setAttributes(
        [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: destination.path)
      finish(.success(Downloaded(fileURL: destination, mimeType: downloadTask.response?.mimeType)))
    } catch {
      finish(.failure(DownloadError.fileSystem("\(error)")))
    }
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let error = error else { return }
    if overCap { return finish(.failure(DownloadError.tooLarge)) }
    let code = (error as? URLError)?.code
    switch code {
    case .some(.timedOut): finish(.failure(DownloadError.timeout))
    case .some(.cancelled): finish(.failure(DownloadError.cancelled))
    default: finish(.failure(DownloadError.network(code?.rawValue ?? 0)))
    }
  }
}
