import Foundation

public enum BucketImageError: Error, Equatable {
  case invalidId
  case notAnImage
  case tooLarge
}

/// The group images the service extension fetched (`bi = artifact:<id>`): one file per artifact id, in the app group.
/// The service extension writes (atomic, so a concurrent reader never sees half a file); the content extension only
/// reads. An artifact id is immutable content, so a file is never overwritten by different bytes. A file name is the
/// id only when `isValidId` holds: no separator, no dot, nothing that could leave the directory.
public struct BucketImageStore {
  /// The image is asked at 256 px; anything far past that is not one of ours.
  public static let maxBytes = 512 * 1024

  private let directory: URL

  public init(directory: URL) { self.directory = directory }

  public init?(config: PushKitConfig) {
    guard
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: config.appGroup)
    else { return nil }
    self.init(directory: container.appendingPathComponent("group-images", isDirectory: true))
  }

  /// A hub artifact id (`HubRoute.artifactId`) restricted to letters, digits, `-` and `_`: the only shape that becomes a file name.
  public static func isValidId(_ id: String) -> Bool {
    HubRoute.artifactId(of: HubRoute.artifactPrefix + id) != nil
      && id.utf8.allSatisfy { ($0 >= 0x30 && $0 <= 0x39) || ($0 >= 0x41 && $0 <= 0x5a) || ($0 >= 0x61 && $0 <= 0x7a) || $0 == 0x2d || $0 == 0x5f }
  }

  /// PNG, JPEG or WebP: the formats the hub serves a still in and the system decodes.
  static func isImage(_ data: Data) -> Bool {
    let png: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    if data.starts(with: png) || data.starts(with: [0xFF, 0xD8, 0xFF]) { return true }
    return data.count > 12 && data.starts(with: Array("RIFF".utf8)) && data.dropFirst(8).starts(with: Array("WEBP".utf8))
  }

  public func write(_ data: Data, id: String) throws {
    guard Self.isValidId(id) else { throw BucketImageError.invalidId }
    guard data.count <= Self.maxBytes else { throw BucketImageError.tooLarge }
    guard Self.isImage(data) else { throw BucketImageError.notAnImage }
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try data.write(to: file(id), options: [.atomic])
  }

  /// The file of an image that is present, else nil (never a path for an id that was not stored).
  public func url(for id: String) -> URL? {
    guard Self.isValidId(id) else { return nil }
    let candidate = file(id)
    return FileManager.default.fileExists(atPath: candidate.path) ? candidate : nil
  }

  private func file(_ id: String) -> URL { directory.appendingPathComponent("\(id).img") }
}
