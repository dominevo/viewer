import Foundation

/// One persisted log line. `message` and `metadata` were redacted before they got here.
public struct PushKitLogEntry: Codable, Equatable, Sendable {
  public let id: String
  /// Epoch milliseconds.
  public let ts: Int64
  /// `info`, `warn` or `error`.
  public let level: String
  public let tag: String
  public let message: String
  public let metadata: [String: String]?
  /// Which process wrote it: `app`, `nse` or `nce`.
  public let source: String
}

/// The kit's log on disk, readable by the app for what the extensions wrote.
///
/// Each source owns one file (`app.json`, `nse.json`, `nce.json`) in a directory of
/// the shared app group container, so no two processes ever write the same file and
/// no lock is needed. Lines are buffered and flushed together after `flushInterval`
/// (the extensions call `flush()` before they hand control back, because the process
/// may be suspended right after). A file is rewritten atomically and keeps its newest
/// `maxEntries`; one that cannot be decoded is renamed aside, never trusted or fatal.
public final class PushKitLogStore: @unchecked Sendable {
  public static let defaultMaxEntries = 2000
  public static let defaultFlushInterval: TimeInterval = 5

  private let directory: URL
  private let maxEntries: Int
  private let flushInterval: TimeInterval
  private let queue = DispatchQueue(label: "push-kit.log-store")
  private var pending: [String: [PushKitLogEntry]] = [:]
  private var scheduled: DispatchWorkItem?

  public init(
    directory: URL, maxEntries: Int = PushKitLogStore.defaultMaxEntries,
    flushInterval: TimeInterval = PushKitLogStore.defaultFlushInterval
  ) {
    self.directory = directory
    self.maxEntries = maxEntries
    self.flushInterval = flushInterval
  }

  private static let sharedLock = NSLock()
  private nonisolated(unsafe) static var sharedStore: PushKitLogStore?

  /// The store of this process, in `<app group>/push-kit/logs`, or nil without a config.
  public static func shared() -> PushKitLogStore? {
    sharedLock.lock()
    defer { sharedLock.unlock() }
    if let sharedStore { return sharedStore }
    guard let config = try? PushKitConfig.load(),
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: config.appGroup)
    else { return nil }
    let store = PushKitLogStore(directory: container.appendingPathComponent("push-kit/logs", isDirectory: true))
    sharedStore = store
    return store
  }

  public func log(
    level: String, tag: String, message: String, metadata: [String: Any] = [:], source: String,
    now: Date = Date()
  ) {
    let safeMetadata = LogRedaction.redact(metadata: metadata).mapValues { "\($0)" }
    let entry = PushKitLogEntry(
      id: UUID().uuidString, ts: Int64((now.timeIntervalSince1970 * 1000).rounded()), level: level, tag: tag,
      message: LogRedaction.redact(text: message), metadata: safeMetadata.isEmpty ? nil : safeMetadata,
      source: source)
    queue.async {
      self.pending[source, default: []].append(entry)
      self.scheduleFlushLocked()
    }
  }

  /// Writes everything buffered. Synchronous: when it returns the lines are on disk.
  public func flush() {
    queue.sync { flushLocked() }
  }

  /// Entries newer than `tsFrom`, oldest first, from every source (or one). `limit` keeps the
  /// OLDEST ones after the cursor so a caller advancing by the last `ts` never skips a line.
  public func readLogs(tsFrom: Int64 = 0, source: String? = nil, limit: Int? = nil) -> [PushKitLogEntry] {
    queue.sync {
      flushLocked()
      let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
      let wanted = files.filter {
        $0.pathExtension == "json" && (source == nil || $0.deletingPathExtension().lastPathComponent == source)
      }
      var entries = wanted.flatMap { readFile($0) }.filter { $0.ts > tsFrom }
      entries.sort { ($0.ts, $0.id) < ($1.ts, $1.id) }
      if let limit, limit >= 0, entries.count > limit { entries = Array(entries.prefix(limit)) }
      return entries
    }
  }

  // MARK: - on the queue

  private func scheduleFlushLocked() {
    guard scheduled == nil else { return }
    let item = DispatchWorkItem { [weak self] in self?.flushLocked() }
    scheduled = item
    queue.asyncAfter(deadline: .now() + flushInterval, execute: item)
  }

  private func flushLocked() {
    scheduled?.cancel()
    scheduled = nil
    guard !pending.isEmpty else { return }
    let batch = pending
    pending = [:]
    try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for (source, entries) in batch {
      let url = fileURL(source)
      var all = readFile(url) + entries
      if all.count > maxEntries { all.removeFirst(all.count - maxEntries) }
      guard let data = try? JSONEncoder().encode(all) else { continue }
      try? data.write(to: url, options: .atomic)
    }
  }

  private func fileURL(_ source: String) -> URL {
    let safe = source.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
    return directory.appendingPathComponent("\(safe.isEmpty ? "unknown" : safe).json")
  }

  private func readFile(_ url: URL) -> [PushKitLogEntry] {
    guard let data = try? Data(contentsOf: url) else { return [] }
    if let entries = try? JSONDecoder().decode([PushKitLogEntry].self, from: data) { return entries }
    let aside = url.deletingPathExtension().appendingPathExtension("corrupt-\(Int(Date().timeIntervalSince1970))")
    try? FileManager.default.removeItem(at: aside)
    try? FileManager.default.moveItem(at: url, to: aside)
    return []
  }
}
