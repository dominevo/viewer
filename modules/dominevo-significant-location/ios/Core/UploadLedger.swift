import Foundation

/// The one upload the system was asked to finish by itself. It holds neither a token nor a position: the positions are
/// in the body file beside it, and the token only in the request the system keeps.
public struct UploadEntry: Codable, Equatable {
  public enum State: String, Codable {
    /// Handed to the system, not answered yet.
    case queued
    /// It ended; `status` and `answer` are what came of it. The app's own code judges them when it next runs.
    case finished
    /// The person left the hub, or the app sends the positions itself. Nothing of it may be kept or heard any more.
    case cancelled
  }

  public let uploadId: String
  public let hubId: String
  /// How long the system may try.
  public let seconds: Double
  public fileprivate(set) var state: State
  /// The HTTP status; nil when no answer came.
  public fileprivate(set) var status: Int?
  public fileprivate(set) var answer: String?
  /// Epoch milliseconds.
  public fileprivate(set) var finishedAt: Double?

  /// As the app's own code reads it; what is not known is left out.
  public var asDictionary: [String: Any] {
    var all: [String: Any] = ["uploadId": uploadId, "hubId": hubId, "state": state.rawValue]
    if let status { all["status"] = status }
    if let answer { all["answer"] = answer }
    if let finishedAt { all["finishedAt"] = finishedAt }
    return all
  }
}

/// Keeps the entry and the body on disk (planning#1317). The app may be ended at any point: whatever is left is put
/// right by `reconcile` at the next launch.
///
/// A phone that was not unlocked since it started cannot read these files. That is not "there is no upload": every
/// call throws then, and nothing is deleted.
public final class UploadLedger {
  public typealias Writer = (Data, URL, Data.WritingOptions) throws -> Void

  public static let maxAnswerBytes = 64 * 1024
  static let entryFile = "entry.json"
  private static let bodySuffix = ".body"
  /// Readable in the background, also while the phone is locked, once it was unlocked after its start.
  private static let options: Data.WritingOptions = [.atomic, .completeFileProtectionUntilFirstUserAuthentication]

  private let directory: URL
  private let write: Writer
  private let lock = NSLock()

  public init(directory: URL, write: @escaping Writer = { try $0.write(to: $1, options: $2) }) {
    self.directory = directory
    self.write = write
  }

  /// nil = there is none (a damaged one counts as none). Throws when the phone cannot say.
  public func entry() throws -> UploadEntry? {
    try locked { try read() }
  }

  /// Nothing was left here. A launch then has nothing to put right.
  public var isEmpty: Bool {
    locked { (try? names().isEmpty) ?? false }
  }

  /// Keeps `body` for the system to read and notes the upload. nil = not begun: there is one already, or the id cannot
  /// be a file name.
  public func begin(uploadId: String, hubId: String, body: Data, seconds: Double) throws -> URL? {
    try locked {
      guard Self.isFileName(uploadId), try read() == nil else { return nil }
      try prepareDirectory()
      try deleteBodies()
      let file = directory.appendingPathComponent(uploadId + Self.bodySuffix)
      do {
        try write(body, file, Self.options)
        try store(UploadEntry(uploadId: uploadId, hubId: hubId, seconds: seconds, state: .queued))
      } catch {
        try? deleteBodies()
        throw error
      }
      return file
    }
  }

  /// The upload ended. false = nobody waits for this answer (another id, answered before, cancelled): it is not kept.
  @discardableResult
  public func finish(uploadId: String, status: Int?, answer: Data?, at: Double) throws -> Bool {
    try locked {
      guard var entry = try read(), entry.uploadId == uploadId, entry.state == .queued else { return false }
      entry.state = .finished
      entry.status = status
      entry.answer = answer.flatMap { $0.count > Self.maxAnswerBytes ? nil : String(data: $0, encoding: .utf8) }
      entry.finishedAt = at
      try store(entry)
      try deleteBodies()
      return true
    }
  }

  /// Notes, before anything else is tried, that the upload for `hubId` is not wanted any more. false = there is none.
  public func markCancelled(hubId: String) throws -> Bool {
    try locked {
      guard var entry = try read(), entry.hubId == hubId else { return false }
      entry.state = .cancelled
      entry.status = nil
      entry.answer = nil
      try store(entry)
      return true
    }
  }

  /// Deletes the body, then the entry: when the first fails the entry is still there to say so.
  public func remove() throws {
    try locked { try clear() }
  }

  /// Compares what was noted with the tasks the system still has, and answers which of those must be cancelled.
  public func reconcile(taskIds: [String]) throws -> [String] {
    try locked {
      guard let entry = try read() else {
        try clear()
        return taskIds
      }
      switch entry.state {
      case .cancelled:
        try clear()
        return taskIds
      case .finished:
        try deleteBodies()
        return taskIds
      case .queued:
        if !taskIds.contains(entry.uploadId) { try clear() }
        return taskIds.filter { $0 != entry.uploadId }
      }
    }
  }

  private func locked<R>(_ run: () throws -> R) rethrows -> R {
    lock.lock()
    defer { lock.unlock() }
    return try run()
  }

  private static func isFileName(_ id: String) -> Bool {
    (1...64).contains(id.count) && id.utf8.allSatisfy { byte in
      (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte) || byte == 45
    }
  }

  private var entryURL: URL { directory.appendingPathComponent(Self.entryFile) }

  private func read() throws -> UploadEntry? {
    let data: Data
    do {
      data = try Data(contentsOf: entryURL)
    } catch CocoaError.fileReadNoSuchFile {
      return nil
    }
    return try? JSONDecoder().decode(UploadEntry.self, from: data)
  }

  private func store(_ entry: UploadEntry) throws {
    try write(JSONEncoder().encode(entry), entryURL, Self.options)
  }

  private func prepareDirectory() throws {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    var folder = directory
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try folder.setResourceValues(values)
  }

  private func names() throws -> [String] {
    do {
      return try FileManager.default.contentsOfDirectory(atPath: directory.path)
    } catch CocoaError.fileReadNoSuchFile {
      return []
    }
  }

  private func deleteBodies() throws {
    for name in try names() where name.hasSuffix(Self.bodySuffix) {
      try FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
  }

  private func clear() throws {
    try deleteBodies()
    if try names().contains(Self.entryFile) { try FileManager.default.removeItem(at: entryURL) }
  }
}
