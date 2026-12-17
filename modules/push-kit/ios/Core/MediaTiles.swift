import CryptoKit
import Foundation

/// One downloadable piece of media of a push (a still, a GIF or a clip).
public struct MediaItem: Equatable {
  public enum Kind: String, Equatable {
    case image = "IMAGE"
    case gif = "GIF"
    case video = "VIDEO"
    case audio = "AUDIO"
  }

  public let kind: Kind
  /// The hub path (`media/<deliveryId>/<kind>[/<n>]`), fetched with the device credential. Never a URL.
  public let path: String
  /// The size of the original, when the hub said (never 0). A hint only: nothing is refused on it unless the bytes
  /// would come back unresized.
  public let bytes: Int?

  public init(kind: Kind, path: String, bytes: Int? = nil) {
    self.kind = kind
    self.path = path
    self.bytes = bytes
  }

  /// The request for the bytes: a GET under the pipeline-analytics plane with the Bearer header.
  public func request(credentials: ApiCredentials, timeout: TimeInterval) -> URLRequest? {
    HubRoute.request(.pipelineAnalytics, path: path, method: "GET", credentials: credentials, timeout: timeout)
  }

  /// The most the extension downloads for this item (the same caps as the notification attachment).
  public var byteCap: Int { AttachmentPolicy.byteCap(mediaType: kind.rawValue) ?? AttachmentPolicy.imageCap }
}

/// The hand-over of the ordered media list between the two extensions. The payload is sealed, so the service
/// extension decides what goes into the clear `userInfo` and the content extension reads it back through the
/// same checks (hub paths only, known kinds only, a short list).
public enum MediaHandOver {
  /// The hub sends up to eight media entries (four to an older app); anything past that is dropped and logged.
  public static let maxItems = 8

  /// Why an entry did not reach the strip. Never carries a URL.
  public struct Drop: Equatable {
    public enum Reason: String, Equatable {
      case overLimit = "over-limit"
      case unknownKind = "unknown-kind"
      case badPath = "bad-path"
    }
    /// The declared kind when it is one the strip knows, else `other`.
    public let kind: String
    public let reason: Reason
  }

  public struct Parsed: Equatable {
    public let items: [MediaItem]
    public let drops: [Drop]
  }

  /// Attachment types that are not strip media at all (a live page, its grant, the sender avatar): not a drop.
  private static let nonMediaTypes: Set<String> = [AttachmentPolicy.liveMediaType, LiveGrant.mediaType, "ICON"]

  /// Payload order, only the kinds the extension can show and only web URLs.
  public static func items(for payload: PushPayload) -> [MediaItem] { parse(for: payload).items }

  public static func parse(for payload: PushPayload) -> Parsed {
    // The hub's `media` list is in `att` order with the live entries left out: its index counts only the four media
    // kinds. A hint whose kind disagrees with the attachment is ignored.
    var index = 0
    let entries: [Entry] = payload.attachments.map { attachment in
      let type = attachment.mediaType.uppercased()
      guard MediaItem.Kind(rawValue: type) != nil else { return Entry(type: type, raw: attachment.value, bytes: nil) }
      defer { index += 1 }
      let hint = index < payload.mediaHints.count ? payload.mediaHints[index] : nil
      return Entry(type: type, raw: attachment.value, bytes: hint?.kind == type ? hint?.bytes : nil)
    }
    return parse(entries: entries)
  }

  /// The `userInfo` value to set, nil when the payload carries no media.
  public static func userInfoValue(for payload: PushPayload) -> [[String: String]]? {
    let list = items(for: payload)
    guard !list.isEmpty else { return nil }
    return list.map { item in
      var entry = ["kind": item.kind.rawValue, "path": item.path]
      if let bytes = item.bytes { entry["bytes"] = String(bytes) }
      return entry
    }
  }

  public static func items(fromUserInfo userInfo: [AnyHashable: Any]) -> [MediaItem] {
    parse(fromUserInfo: userInfo).items
  }

  public static func parse(fromUserInfo userInfo: [AnyHashable: Any]) -> Parsed {
    guard let raw = userInfo[PushKitUserInfo.media] as? [[String: Any]] else { return Parsed(items: [], drops: []) }
    return parse(
      entries: raw.map { entry in
        Entry(
          type: (entry["kind"] as? String) ?? "", raw: (entry["path"] as? String) ?? "",
          bytes: (entry["bytes"] as? String).flatMap { Int($0) }.flatMap { $0 > 0 ? $0 : nil })
      })
  }

  /// One line per dropped entry: its kind and the reason. Counts and kinds only, never a URL.
  public static func log(_ drops: [Drop], to log: PushKitLog) {
    for drop in drops {
      log.warning("media entry dropped", ["kind": drop.kind, "reason": drop.reason.rawValue])
    }
  }

  private struct Entry {
    let type: String
    let raw: String
    let bytes: Int?
  }

  private static func parse(entries: [Entry]) -> Parsed {
    var result: [MediaItem] = []
    var drops: [Drop] = []
    for entry in entries {
      let (type, raw) = (entry.type, entry.raw)
      let upper = type.uppercased()
      if nonMediaTypes.contains(upper) { continue }
      guard let kind = MediaItem.Kind(rawValue: upper) else {
        drops.append(Drop(kind: "other", reason: .unknownKind))
        continue
      }
      guard HubRoute.segments(of: raw, leading: ["media"], count: 3...4) != nil else {
        drops.append(Drop(kind: kind.rawValue, reason: .badPath))
        continue
      }
      if result.count == maxItems {
        drops.append(Drop(kind: kind.rawValue, reason: .overLimit))
        continue
      }
      result.append(MediaItem(kind: kind, path: raw, bytes: entry.bytes))
    }
    return Parsed(items: result, drops: drops)
  }
}

/// The strip's geometry, shared with the view so the tests can pin that a full strip scrolls instead of clipping.
public enum MediaStripMetrics {
  public static let tileWidth: Double = 84
  public static let spacing: Double = 8
  public static let margin: Double = 12

  public static func contentWidth(tiles: Int) -> Double {
    guard tiles > 0 else { return 0 }
    return Double(tiles) * tileWidth + Double(tiles - 1) * spacing + 2 * margin
  }
}

public enum MediaTileKind: Equatable {
  case live, still, gif, clip, audio, otherStill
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

  /// Order: live, the still, the GIF, the clip, the audio, then the other stills in hub order.
  public static func build(items: [MediaItem], hasLive: Bool) -> MediaTileModel {
    let stillIndex = items.firstIndex { $0.kind == .image }
    let stillID = stillIndex.map { "m\($0)" }
    var media: [(rank: Int, index: Int, tile: MediaTile)] = []
    for (index, item) in items.enumerated() {
      let id = "m\(index)"
      switch item.kind {
      case .image:
        let isStill = index == stillIndex
        media.append((isStill ? 0 : 4, index, MediaTile(id: id, kind: isStill ? .still : .otherStill, item: item, posterID: nil)))
      case .gif:
        media.append((1, index, MediaTile(id: id, kind: .gif, item: item, posterID: stillID)))
      case .video:
        media.append((2, index, MediaTile(id: id, kind: .clip, item: item, posterID: stillID)))
      case .audio:
        media.append((3, index, MediaTile(id: id, kind: .audio, item: item, posterID: nil)))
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

  /// Hex SHA-256 of the hub path: the same delivery media is the same file.
  public static func key(for path: String) -> String {
    SHA256.hash(data: Data(path.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  /// `<key>.<extension>`; the extension comes from the same allow-list as the attachment.
  public static func fileName(for item: MediaItem) -> String {
    let ext = AttachmentPolicy.fileExtension(mediaType: item.kind.rawValue, urlPath: item.path, mimeType: nil) ?? "bin"
    return "\(key(for: item.path)).\(ext)"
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
  public enum Label { case live, gif, clip, audio, unavailable, gone, retry }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (label, italian) {
    case (.live, _): return "LIVE"
    case (.gif, _): return "GIF"
    case (.clip, _): return "Clip"
    case (.audio, _): return "Audio"
    case (.unavailable, true): return "Non disponibile"
    case (.unavailable, false): return "Unavailable"
    case (.gone, true): return "Non più disponibile"
    case (.gone, false): return "No longer available"
    case (.retry, true): return "Riprova"
    case (.retry, false): return "Retry"
    }
  }
}
