import Foundation

/// Fetches the media of a push into a file cache in the App Group, so a second look at the notification (or a
/// sibling push naming the same path) needs no download. Keyed by a hash of the hub path (`MediaCache`), capped per
/// kind by `AttachmentPolicy`, downloaded with the same `Downloader` and device credential as the service extension. No database:
/// the file system is the index, and a file nobody opened for a day is cleared on open.
final class MediaPrefetcher: @unchecked Sendable {
  private let directory: URL
  private let log: PushKitLog
  private let credentials: ApiCredentials?
  private let onCredentialRefused: CredentialRefusedHandler?

  init(appGroup: String?, credentials: ApiCredentials?, onCredentialRefused: CredentialRefusedHandler?, log: PushKitLog) {
    self.onCredentialRefused = onCredentialRefused
    self.credentials = credentials
    let base =
      appGroup.flatMap { FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) }
      ?? FileManager.default.temporaryDirectory
    self.directory = base.appendingPathComponent(MediaCache.relativeDirectory, isDirectory: true)
    self.log = log
  }

  /// Clears files that outlived `MediaCache.maxAge`, then the oldest until the folder fits `MediaCache.maxTotalBytes`.
  /// A download in flight lands under a temporary directory and is moved in whole, so a file here is complete.
  func prune(now: Date = Date(), protected: Set<String> = []) {
    let manager = FileManager.default
    let keys: [URLResourceKey] = [.contentModificationDateKey, .fileSizeKey]
    guard
      let files = try? manager.contentsOfDirectory(
        at: directory, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles])
    else { return }
    let entries = files.compactMap { file -> MediaCache.Entry? in
      guard let values = try? file.resourceValues(forKeys: Set(keys)), let modified = values.contentModificationDate
      else { return nil }
      return MediaCache.Entry(name: file.lastPathComponent, bytes: Int64(values.fileSize ?? 0), modified: modified)
    }
    for name in MediaCache.evictions(entries: entries, now: now, protected: protected) {
      try? manager.removeItem(at: directory.appendingPathComponent(name))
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
    guard let credentials = credentials else { throw MediaFetchError.noCredentials }
    guard let request = item.request(credentials: credentials, timeout: 20) else {
      throw HubRoute.artifactUnavailableReason(value: item.path, credentials: credentials) == "insecure-endpoint"
        ? MediaFetchError.insecureEndpoint : MediaFetchError.badPath
    }
    let downloaded: Downloaded
    do {
      downloaded = try await Downloader(byteCap: item.byteCap).download(request)
    } catch let error as DownloadError {
      error.reportRefusal(token: credentials.token, to: onCredentialRefused)
      throw error
    }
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

/// Why a media fetch never left the phone.
enum MediaFetchError: Error {
  case noCredentials
  case badPath
  case insecureEndpoint
}
