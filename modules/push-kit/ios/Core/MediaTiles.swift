import CryptoKit
import Foundation

/// One downloadable piece of media of a push (a still, a GIF or a clip).
public struct MediaItem: Equatable {
  public enum Kind: String, Equatable {
    case image = "IMAGE"
    case gif = "GIF"
    case video = "VIDEO"
  }

  public let kind: Kind
  public let url: URL

  public init(kind: Kind, url: URL) {
    self.kind = kind
    self.url = url
  }

  /// The most the extension downloads for this item (the same caps as the notification attachment).
  public var byteCap: Int { AttachmentPolicy.byteCap(mediaType: kind.rawValue) ?? AttachmentPolicy.imageCap }
}

/// The hand-over of the ordered media list between the two extensions. The payload is sealed, so the service
/// extension decides what goes into the clear `userInfo` and the content extension reads it back through the
/// same checks (web URLs only, known kinds only, a short list).
public enum MediaHandOver {
  /// The hub sends up to four media entries; anything past that is ignored.
  public static let maxItems = 4

  /// Payload order, only the kinds the extension can show and only web URLs.
  public static func items(for payload: PushPayload) -> [MediaItem] {
    items(from: payload.attachments.map { ($0.mediaType, $0.url) })
  }

  /// The `userInfo` value to set, nil when the payload carries no media.
  public static func userInfoValue(for payload: PushPayload) -> [[String: String]]? {
    let list = items(for: payload)
    guard !list.isEmpty else { return nil }
    return list.map { ["kind": $0.kind.rawValue, "url": $0.url.absoluteString] }
  }

  public static func items(fromUserInfo userInfo: [AnyHashable: Any]) -> [MediaItem] {
    guard let raw = userInfo[PushKitUserInfo.media] as? [[String: Any]] else { return [] }
    return items(
      from: raw.compactMap { entry in
        guard let kind = entry["kind"] as? String, let url = entry["url"] as? String else { return nil }
        return (kind, url)
      })
  }

  private static func items(from pairs: [(String, String)]) -> [MediaItem] {
    var result: [MediaItem] = []
    for (type, raw) in pairs {
      guard let kind = MediaItem.Kind(rawValue: type.uppercased()), let url = URL(string: raw),
        AttachmentPolicy.isDownloadable(url)
      else { continue }
      result.append(MediaItem(kind: kind, url: url))
      if result.count == maxItems { break }
    }
    return result
  }
}

public enum MediaTileKind: Equatable {
  case live, still, gif, clip, otherStill
}

public struct MediaTile: Equatable {
  /// `live`, or `m<index>` of the item in the hand-over list.
  public let id: String
  public let kind: MediaTileKind
  /// nil for the live tile.
  public let item: MediaItem?
  /// The tile whose picture stands in for this one while it has none of its own (a GIF, a clip, live).
  public let posterID: String?
}

/// What the strip under the main pane shows, and what the pane shows first.
public struct MediaTileModel: Equatable {
  public let tiles: [MediaTile]

  /// The still, never live: the extension never starts a live view on its own. A push whose only media is live
  /// has nothing else to show, so live is the default only then.
  public var defaultID: String? {
    tiles.first { $0.kind == .still }?.id ?? tiles.first { $0.kind != .live }?.id ?? tiles.first?.id
  }

  /// One item is the pane itself: a strip of one tile would only repeat it.
  public var showsStrip: Bool { tiles.count > 1 }

  public func tile(id: String) -> MediaTile? { tiles.first { $0.id == id } }

  /// Order: live, the still, the GIF, the clip, then the other stills in hub order.
  public static func build(items: [MediaItem], hasLive: Bool) -> MediaTileModel {
    let stillIndex = items.firstIndex { $0.kind == .image }
    let stillID = stillIndex.map { "m\($0)" }
    var media: [(rank: Int, index: Int, tile: MediaTile)] = []
    for (index, item) in items.enumerated() {
      let id = "m\(index)"
      switch item.kind {
      case .image:
        let isStill = index == stillIndex
        media.append((isStill ? 0 : 3, index, MediaTile(id: id, kind: isStill ? .still : .otherStill, item: item, posterID: nil)))
      case .gif:
        media.append((1, index, MediaTile(id: id, kind: .gif, item: item, posterID: stillID)))
      case .video:
        media.append((2, index, MediaTile(id: id, kind: .clip, item: item, posterID: stillID)))
      }
    }
    var tiles = media.sorted { ($0.rank, $0.index) < ($1.rank, $1.index) }.map(\.tile)
    if hasLive { tiles.insert(MediaTile(id: "live", kind: .live, item: nil, posterID: stillID), at: 0) }
    return MediaTileModel(tiles: tiles)
  }
}

/// The App Group file cache of the media the content extension fetched when it opened.
public enum MediaCache {
  public static let relativeDirectory = "push-kit/media-cache"
  /// A file nobody opened for a day is cleared the next time an extension opens.
  public static let maxAge: TimeInterval = 24 * 60 * 60

  /// Hex SHA-256 of the full URL: the same URL is the same file, a different query is a different one.
  public static func key(for url: URL) -> String {
    SHA256.hash(data: Data(url.absoluteString.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  /// `<key>.<extension>`; the extension comes from the same allow-list as the attachment.
  public static func fileName(for item: MediaItem) -> String {
    let ext = AttachmentPolicy.fileExtension(mediaType: item.kind.rawValue, urlPath: item.url.path, mimeType: nil) ?? "bin"
    return "\(key(for: item.url)).\(ext)"
  }

  public static func isExpired(modified: Date, now: Date) -> Bool {
    now.timeIntervalSince(modified) > maxAge
  }

  /// The cache never holds more than this after a prune.
  public static let maxTotalBytes: Int64 = 150 * 1024 * 1024

  public struct Entry: Equatable {
    public let name: String
    public let bytes: Int64
    public let modified: Date
    public init(name: String, bytes: Int64, modified: Date) {
      self.name = name
      self.bytes = bytes
      self.modified = modified
    }
  }

  /// The names to delete: every expired file, then the oldest-modified of the rest until the total fits
  /// `maxTotalBytes`. A hit renews a file's mtime, so the one on screen is the last to go; `protected` names
  /// (a download being written) are never returned.
  public static func evictions(
    entries: [Entry], now: Date, protected: Set<String> = [], maxTotalBytes: Int64 = MediaCache.maxTotalBytes
  ) -> [String] {
    var doomed: [String] = []
    var kept: [Entry] = []
    for entry in entries {
      if !protected.contains(entry.name), isExpired(modified: entry.modified, now: now) {
        doomed.append(entry.name)
      } else {
        kept.append(entry)
      }
    }
    var total = kept.reduce(Int64(0)) { $0 + $1.bytes }
    for entry in kept.sorted(by: { ($0.modified, $0.name) < ($1.modified, $1.name) }) where total > maxTotalBytes {
      if protected.contains(entry.name) { continue }
      doomed.append(entry.name)
      total -= entry.bytes
    }
    return doomed
  }
}

/// Short texts of the content extension. Two languages, like `FallbackText`: the extension has no catalog.
public enum MediaText {
  public enum Label { case live, gif, clip, unavailable, retry }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (label, italian) {
    case (.live, _): return "LIVE"
    case (.gif, _): return "GIF"
    case (.clip, _): return "Clip"
    case (.unavailable, true): return "Non disponibile"
    case (.unavailable, false): return "Unavailable"
    case (.retry, true): return "Riprova"
    case (.retry, false): return "Retry"
    }
  }
}
