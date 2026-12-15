import Foundation

public enum BucketImageError: Error, Equatable {
  case invalidHash
  case notPNG
  case tooLarge
}

/// The bucket images the app downloaded (planning#1233): one normalised PNG per content hash, in the app group.
/// The app writes and prunes; the service extension also writes, for an image its push names that the app has not
/// fetched yet (atomic, so a concurrent reader never sees half a file); the content extension only reads. A name is the hub's 12-hex content hash, so a file is
/// never overwritten by different bytes and a changed image is simply a new file the next sync fetches.
public struct BucketImageStore {
  /// The hub stores a 256-px PNG; anything far past that is not one of ours.
  public static let maxBytes = 512 * 1024
  private static let pngSignature: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]

  private let directory: URL

  public init(directory: URL) { self.directory = directory }

  public init?(config: PushKitConfig) {
    guard
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: config.appGroup)
    else { return nil }
    self.init(directory: container.appendingPathComponent("bucket-images", isDirectory: true))
  }

  /// 12 lowercase hex digits: the only shape that becomes a file name.
  public static func isValidHash(_ hash: String) -> Bool {
    hash.count == 12 && hash.utf8.allSatisfy { ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x61 && $0 <= 0x66) }
  }

  public func write(_ data: Data, hash: String) throws {
    guard Self.isValidHash(hash) else { throw BucketImageError.invalidHash }
    guard data.count <= Self.maxBytes else { throw BucketImageError.tooLarge }
    guard data.starts(with: Self.pngSignature) else { throw BucketImageError.notPNG }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try data.write(to: file(hash), options: [.atomic])
  }

  /// The file of an image that is present, else nil (never a path for a hash that was not stored).
  public func url(for hash: String) -> URL? {
    guard Self.isValidHash(hash) else { return nil }
    let candidate = file(hash)
    return FileManager.default.fileExists(atPath: candidate.path) ? candidate : nil
  }

  public func hashes() -> [String] {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
    return names.compactMap { name in
      guard name.hasSuffix(".png") else { return nil }
      let hash = String(name.dropLast(".png".count))
      return Self.isValidHash(hash) ? hash : nil
    }.sorted()
  }

  /// Removes every stored image whose hash is not in `keep`. Returns how many went.
  @discardableResult
  public func prune(keeping keep: Set<String>) -> Int {
    var removed = 0
    for hash in hashes() where !keep.contains(hash) {
      if (try? FileManager.default.removeItem(at: file(hash))) != nil { removed += 1 }
    }
    return removed
  }

  private func file(_ hash: String) -> URL { directory.appendingPathComponent("\(hash).png") }
}
