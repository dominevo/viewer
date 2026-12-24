import CryptoKit
import Foundation

/// The answers not yet taken by the hub (planning#1504), in the App Group container so the content extension and the
/// app both see them. ONE FILE PER ANSWER: two processes write here, and a shared file would need a lock both honour
/// across a process that the system kills when the notification is dismissed. A file is written whole (atomically) and
/// only ever removed, never edited.
///
/// A file holds the credential slot, the delivery reference, the step and choice ids and two times. It holds no host and
/// no credential (both are read from the slot when it is sent), and a step id is never a file name.
///
/// Bounded twice: an answer older than `maxAge` is dropped (the hub's own window for a delivery), and past `maxCount`
/// the oldest go first.
public struct AskAnswerQueue {
  public static let folder = "ask-answers"
  public static let maxCount = 200
  public static let maxAge: TimeInterval = 24 * 60 * 60
  /// The most one file may be; an answer is a few short ids.
  static let maxFileBytes = 1024

  public struct Entry: Equatable {
    public let slot: String
    public let delivery: String
    public let answer: AskAnswer
    public let queuedAt: Date
    let file: URL
  }

  public typealias Log = (String, [String: Any]) -> Void

  private let directory: URL
  private let maxCount: Int
  private let log: Log?

  /// `log` hears of every answer the queue gives up on: how many and why, never which.
  public init(directory: URL, maxCount: Int = AskAnswerQueue.maxCount, log: Log? = nil) {
    self.directory = directory
    self.maxCount = maxCount
    self.log = log
  }

  /// The queue of the App Group named by the config; nil where there is no container (a test host, an unsigned build).
  public init?(appGroup: String, log: Log? = nil) {
    guard let container = SlotCaches.directory(appGroup: appGroup) else { return nil }
    self.init(directory: container.appendingPathComponent(Self.folder, isDirectory: true), log: log)
  }

  // MARK: writing

  /// Holds one answer until the hub takes it. True when it is held after the call: written now, or already there (the
  /// first answer of a step stands, here as on the hub). False when it cannot be an answer or the write failed.
  ///
  /// With `prune` off this is one small file written whole and nothing else: no folder is listed and no other file is
  /// read, so a tap may call it where it stands. The bounds are then applied by the next read (`entries`).
  @discardableResult
  public func enqueue(slot: String, delivery: String, answer: AskAnswer, now: Date = Date(), prune: Bool = true) -> Bool {
    guard let file = file(slot: slot, delivery: delivery, step: answer.step), answer.isWellFormed else { return false }
    if FileManager.default.fileExists(atPath: file.path) { return true }
    let record: [String: Any] = [
      "v": 1, "slot": slot, "dlv": delivery, "step": answer.step, "choice": answer.choice, "at": NSNumber(value: answer.at),
      "queued": now.timeIntervalSince1970,
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys]) else { return false }
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      // Readable while the phone is locked after its first unlock: a notification is answered from the lock screen.
      try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      return false
    }
    if prune { _ = entries(now: now) }
    return true
  }

  public func remove(_ entry: Entry) { try? FileManager.default.removeItem(at: entry.file) }

  // MARK: reading

  /// What is held, oldest first. Reading is also the pruning: an answer past its age, a file that is not an answer and
  /// whatever is over the count are removed here, and each of the three is logged with its count.
  public func entries(now: Date = Date()) -> [Entry] {
    guard let names = try? FileManager.default.contentsOfDirectory(atPath: directory.path) else { return [] }
    var kept: [Entry] = []
    var expired = 0
    var unreadable = 0
    for name in names.sorted() where name.hasSuffix(".json") {
      let file = directory.appendingPathComponent(name)
      // A file that cannot be read now (protection, a write in progress elsewhere) is left for the next pass.
      guard let data = try? Data(contentsOf: file) else { continue }
      guard let entry = Self.entry(from: data, file: file) else {
        try? FileManager.default.removeItem(at: file)
        unreadable += 1
        continue
      }
      guard abs(now.timeIntervalSince(entry.queuedAt)) <= Self.maxAge else {
        try? FileManager.default.removeItem(at: file)
        expired += 1
        continue
      }
      kept.append(entry)
    }
    let ordered = kept.sorted { ($0.queuedAt, $0.answer.at, $0.file.lastPathComponent) < ($1.queuedAt, $1.answer.at, $1.file.lastPathComponent) }
    let excess = max(0, ordered.count - maxCount)
    ordered.prefix(excess).forEach(remove)
    for (reason, count) in [("expired", expired), ("unreadable", unreadable), ("over-cap", excess)] where count > 0 {
      log?("ask answers dropped unsent", ["reason": reason, "count": count])
    }
    return Array(ordered.dropFirst(excess))
  }

  /// The answers held for one delivery of one slot, oldest first.
  public func answers(slot: String, delivery: String, now: Date = Date()) -> [AskAnswer] {
    entries(now: now).filter { $0.slot == slot && $0.delivery == delivery }.map(\.answer)
  }

  // MARK: files

  private static let slotCharacters = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")

  static func isSlot(_ value: String) -> Bool {
    !value.isEmpty && value.count <= 64 && value.unicodeScalars.allSatisfy(slotCharacters.contains)
  }

  /// `<slot>.<dlv>.<hash of the step>.json`: one name per step of a delivery, so the same answer is one file whoever writes it.
  private func file(slot: String, delivery: String, step: String) -> URL? {
    guard Self.isSlot(slot), HubRoute.isDeliveryRef(delivery) else { return nil }
    let digest = SHA256.hash(data: Data(step.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
    return directory.appendingPathComponent("\(slot).\(delivery).\(digest).json")
  }

  private static func entry(from data: Data, file: URL) -> Entry? {
    guard data.count <= maxFileBytes, let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      (object["v"] as? NSNumber)?.intValue == 1, let slot = object["slot"] as? String, isSlot(slot),
      let delivery = object["dlv"] as? String, HubRoute.isDeliveryRef(delivery), let step = object["step"] as? String,
      let choice = object["choice"] as? String, let at = (object["at"] as? NSNumber)?.int64Value,
      let queued = (object["queued"] as? NSNumber)?.doubleValue, queued.isFinite
    else { return nil }
    let answer = AskAnswer(step: step, choice: choice, at: at)
    guard answer.isWellFormed else { return nil }
    return Entry(slot: slot, delivery: delivery, answer: answer, queuedAt: Date(timeIntervalSince1970: queued), file: file)
  }
}
