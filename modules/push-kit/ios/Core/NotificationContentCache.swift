import Foundation

/// The content areas the service extension read when the push arrived, kept for the content extension (planning#1502): one
/// file per delivery of a hub in the App Group media-cache folder, the hub's own bytes and nothing else. A content is frozen
/// with its delivery, so a file that decodes is the answer and no request is made for it. The answers of its `ask` block
/// change and are never kept here.
///
/// The files are bounded in number and age, and the media prune of the content extension treats them like any other.
public struct NotificationContentCache {
  /// More contents than this and the least recently used go.
  public static let maxFiles = 64
  private static let prefix = "content-"
  private let directory: URL
  private let now: () -> Date

  public init(directory: URL, now: @escaping () -> Date = Date.init) {
    self.directory = directory
    self.now = now
  }

  public init?(appGroup: String?) {
    guard let appGroup, let base = SlotCaches.directory(appGroup: appGroup) else { return nil }
    self.init(directory: base.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true))
  }

  /// `content-<hash of the slot>-<hash of the delivery>.json`; nil when `path` is not a content reference. The slot has its
  /// own part of the name: two hubs may use the same delivery reference, and a purge finds the files of one slot by it.
  public static func fileName(slot: PushSlot, path: String) -> String? {
    NotificationContentClient.segments(of: path).map { "\(slotPrefix(slot))\(MediaCache.key(for: $0[1])).json" }
  }

  private static func slotPrefix(_ slot: PushSlot) -> String { "\(prefix)\(MediaCache.key(for: slot.id))-" }

  /// Whether a file of the media-cache folder is a content of `slot` (`SlotCaches.purge`).
  static func isContent(_ name: String, of slot: PushSlot) -> Bool { name.hasPrefix(slotPrefix(slot)) }

  private func file(slot: PushSlot, path: String) -> URL? {
    Self.fileName(slot: slot, path: path).map(directory.appendingPathComponent)
  }

  /// Keeps an answer of the hub to a read begun at `readAt`. False, and nothing is written, when it is over the cap, when
  /// this build would not draw it, when the slot was purged since `readAt`, or when the write failed. The write is atomic: a reader finds a whole file or none.
  @discardableResult
  public func write(_ body: Data, slot: PushSlot, path: String, readAt: Date) -> Bool {
    guard let file = file(slot: slot, path: path), body.count <= NotificationContentLimits.maxBytes,
      case .success = NotificationContentWire.decode(body)
    else { return false }
    var written = false
    SlotCaches.writeMediaCache(directory, purgeOf: slot, readAt: readAt) {
      do {
        try FileManager.default.createDirectory(
          at: directory, withIntermediateDirectories: true,
          attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        try body.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      } catch {
        return
      }
      prune(keeping: file.lastPathComponent)
      written = true
    }
    return written
  }

  /// The kept content of a delivery, marked as just used; nil when there is none. A file that cannot be read or that the
  /// decoder refuses is removed: the caller asks the hub.
  public func read(slot: PushSlot, path: String) -> NotificationContent? {
    guard let file = file(slot: slot, path: path), FileManager.default.fileExists(atPath: file.path) else { return nil }
    guard let body = try? Data(contentsOf: file), case .success(let content) = NotificationContentWire.decode(body) else {
      try? FileManager.default.removeItem(at: file)
      return nil
    }
    try? FileManager.default.setAttributes([.modificationDate: now()], ofItemAtPath: file.path)
    return content
  }

  /// Removes the contents nobody opened for `MediaCache.maxAge`, then the least recently used over `maxFiles`; never `kept`.
  private func prune(keeping kept: String) {
    let keys: Set<URLResourceKey> = [.contentModificationDateKey]
    guard let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
    else { return }
    let moment = now()
    let others = files.filter { $0.lastPathComponent.hasPrefix(Self.prefix) && $0.pathExtension == "json" && $0.lastPathComponent != kept }
      .map { (file: $0, modified: (try? $0.resourceValues(forKeys: keys).contentModificationDate) ?? .distantPast) }
      .sorted { $0.modified > $1.modified }
    for (index, entry) in others.enumerated() where index >= Self.maxFiles - 1 || MediaCache.isExpired(modified: entry.modified, now: moment) {
      try? FileManager.default.removeItem(at: entry.file)
    }
  }
}
