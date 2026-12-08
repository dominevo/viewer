import Foundation

/// One persisted log line. `message` and `metadata` were redacted before they got here.
public struct PushKitLogEntry: Codable, Equatable, Sendable {
  public let id: String
  /// Monotonic within its source, assigned when the line is logged and never reused
  /// (it also survives a wiped file: it never goes below the current time in ms).
  /// A reader's cursor is this, not `ts`, so a late flush or equal timestamps lose nothing.
  public let seq: Int64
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
/// the shared app group container. Assumption: ONE writer process per file, so there
/// is no lock. Two notification-service processes can overlap now and then; their
/// read-modify-write is then last-writer-wins and may drop a few lines, and their
/// sequence numbers may repeat (the reader keeps one cursor per source). Lines are buffered and flushed together after `flushInterval`
/// (the extensions call `flush()` before they hand control back, because the process
/// may be suspended right after). A file is rewritten atomically and keeps its newest
/// `maxEntries`; one that cannot be decoded is renamed aside (at most `maxCorruptFiles`
/// kept per source), never trusted or fatal.
public final class PushKitLogStore: @unchecked Sendable {
  public static let defaultMaxEntries = 2000
  public static let defaultFlushInterval: TimeInterval = 5
  public static let maxCorruptFiles = 2

  private let directory: URL
  private let maxEntries: Int
  private let flushInterval: TimeInterval
  private let queue = DispatchQueue(label: "push-kit.log-store")
  private var pending: [String: [PushKitLogEntry]] = [:]
  private var scheduled: DispatchWorkItem?
  private var lastSeq: [String: Int64] = [:]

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
    let ts = Int64((now.timeIntervalSince1970 * 1000).rounded())
    let text = LogRedaction.redact(text: message)
    queue.async {
      let seq = self.nextSeq(source, floor: ts)
      let entry = PushKitLogEntry(
        id: UUID().uuidString, seq: seq, ts: ts, level: level, tag: tag, message: text,
        metadata: safeMetadata.isEmpty ? nil : safeMetadata, source: source)
      self.pending[source, default: []].append(entry)
      self.scheduleFlushLocked()
    }
  }

  /// Writes everything buffered. Synchronous: when it returns the lines are on disk.
  public func flush() {
    queue.sync { flushLocked() }
  }

  /// The entries of ONE source with `seq` greater than `afterSeq`, in seq order. `limit` keeps the
  /// first ones after the cursor, so a caller advancing by the last `seq` never skips a line.
  public func readLogs(source: String, afterSeq: Int64 = 0, limit: Int? = nil) -> [PushKitLogEntry] {
    queue.sync {
      flushLocked()
      var entries = readFile(fileURL(source)).filter { $0.seq > afterSeq }
      entries.sort { ($0.seq, $0.ts) < ($1.seq, $1.ts) }
      if let limit, limit >= 0, entries.count > limit { entries = Array(entries.prefix(limit)) }
      return entries
    }
  }

  // MARK: - on the queue

  /// Next number for a source: above the last one used, the last one on disk, and the clock.
  private func nextSeq(_ source: String, floor: Int64) -> Int64 {
    let known = lastSeq[source] ?? max(readSeqFile(source), readFile(fileURL(source)).map(\.seq).max() ?? 0)
    let next = max(known + 1, floor)
    lastSeq[source] = next
    return next
  }

  private func seqURL(_ source: String) -> URL { fileURL(source).deletingPathExtension().appendingPathExtension("seq") }

  private func readSeqFile(_ source: String) -> Int64 {
    guard let text = try? String(contentsOf: seqURL(source), encoding: .utf8) else { return 0 }
    return Int64(text.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
  }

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
      if let last = lastSeq[source] { try? Data(String(last).utf8).write(to: seqURL(source), options: .atomic) }
    }
  }

  private func fileURL(_ source: String) -> URL {
    let safe = source.filter { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }
    return directory.appendingPathComponent("\(safe.isEmpty ? "unknown" : safe).json")
  }

  private func readFile(_ url: URL) -> [PushKitLogEntry] {
    guard let data = try? Data(contentsOf: url) else { return [] }
    if let entries = try? JSONDecoder().decode([PushKitLogEntry].self, from: data) { return entries }
    let source = url.deletingPathExtension().lastPathComponent
    let aside = url.deletingPathExtension().appendingPathExtension("corrupt-\(Int(Date().timeIntervalSince1970 * 1000))")
    try? FileManager.default.moveItem(at: url, to: aside)
    purgeCorrupt(source: source)
    return []
  }

  private func purgeCorrupt(source: String) {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    let old = names.filter { $0.hasPrefix("\(source).corrupt-") }.sorted()
    for name in old.dropLast(Self.maxCorruptFiles) {
      try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
    }
  }
}
