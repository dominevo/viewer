import Foundation

/// Fetches the media of a push into a file cache in the App Group, so a second look at the notification (or a
/// sibling push naming the same URL) needs no download. Keyed by a hash of the URL (`MediaCache`), capped per
/// kind by `AttachmentPolicy`, downloaded with the same `Downloader` as the service extension. No database:
/// the file system is the index, and a file nobody opened for a day is cleared on open.
final class MediaPrefetcher: @unchecked Sendable {
  private let directory: URL
  private let log: PushKitLog

  init(appGroup: String?, log: PushKitLog) {
    let base =
      appGroup.flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      ?? FileManager.default.temporaryDirectory
    self.directory = base.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true)
    self.log = log
  }

  /// Clears files that outlived `MediaCache.maxAge`.
  func prune(now: Date = Date()) {
    let manager = FileManager.default
    guard
      let files = try? manager.contentsOfDirectory(
        at: directory, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles])
    else { return }
    for file in files {
      let modified = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
      if let modified, MediaCache.isExpired(modified: modified, now: now) { try? manager.removeItem(at: file) }
    }
  }

  func cachedFile(for item: MediaItem) -> URL? {
    let file = directory.appendingPathComponent(MediaCache.fileName(for: item))
    guard FileManager.default.fileExists(atPath: file.path) else { return nil }
    // A hit renews the file: it is in use.
    try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: file.path)
    return file
  }

  /// The cached file, or a download into the cache. Throws what `Downloader` throws (over the cap, bad status).
  func fetch(_ item: MediaItem) async throws -> URL {
    if let hit = cachedFile(for: item) { return hit }
    let downloaded = try await Downloader(byteCap: item.byteCap).download(item.url)
    let manager = FileManager.default
    try manager.createDirectory(
      at: directory, withIntermediateDirectories: true,
      attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
    let destination = directory.appendingPathComponent(MediaCache.fileName(for: item))
    if manager.fileExists(atPath: destination.path) { try manager.removeItem(at: destination) }
    try manager.moveItem(at: downloaded.fileURL, to: destination)
    try? manager.removeItem(at: downloaded.fileURL.deletingLastPathComponent())
    return destination
  }
}
