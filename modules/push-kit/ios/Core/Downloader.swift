import Foundation

enum DownloadError: Error, Equatable {
  case notDownloadable
  case badStatus(Int)
  case tooLarge
  case failed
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

  func download(_ url: URL) async throws -> Downloaded {
    guard AttachmentPolicy.isDownloadable(url) else { throw DownloadError.notDownloadable }
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = timeout
    configuration.timeoutIntervalForResource = timeout
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    self.session = session
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        self.continuation = continuation
        let task = session.downloadTask(with: url)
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
    let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else { return finish(.failure(DownloadError.badStatus(status))) }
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
      finish(.failure(DownloadError.failed))
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard error != nil else { return }
    finish(.failure(overCap ? DownloadError.tooLarge : DownloadError.failed))
  }
}
