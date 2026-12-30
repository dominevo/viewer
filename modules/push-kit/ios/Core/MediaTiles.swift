import CryptoKit
import Foundation

/// One downloadable piece of media of a push (a still, a GIF or a clip).
public struct MediaItem: Equatable {
  public enum Kind: String, Equatable {
    case image = "IMAGE"
    case gif = "GIF"
    case video = "VIDEO"
    case audio = "AUDIO"

    /// The suffix of a still or a GIF the hub is still making (`GIF_PENDING`, planning#1754).
    private static let pendingSuffix = "_PENDING"
    var pendingWire: String { rawValue + Kind.pendingSuffix }

    /// The kind a type of the push names, and whether the hub is still making it. No other kind is ever pending.
    static func of(wire type: String) -> (kind: Kind, pending: Bool)? {
      if let kind = Kind(rawValue: type) { return (kind, false) }
      return [.image, .gif].first { $0.pendingWire == type }.map { ($0, true) }
    }
  }

  public let kind: Kind
  /// The attachment value `artifact:<id>`, fetched with the device credential. Never a URL.
  public let path: String
  /// The size of the original, when the hub said (never 0). A hint only: nothing is refused on it unless the bytes
  /// would come back unresized.
  public let bytes: Int?
  /// The hub is still making it: never downloaded by the service extension, asked for until it comes by whoever shows it.
  public let pending: Bool

  public init(kind: Kind, path: String, bytes: Int? = nil, pending: Bool = false) {
    self.kind = kind
    self.path = path
    self.bytes = bytes
    self.pending = pending
  }

  /// The same item once the hub has it.
  var ready: MediaItem { MediaItem(kind: kind, path: path, bytes: bytes) }

  /// The request for the bytes: a GET of the artifact with the Bearer header, at the original size.
  public func request(credentials: ApiCredentials, timeout: TimeInterval) -> URLRequest? {
    HubRoute.artifactRequest(value: path, mediaType: kind.rawValue, credentials: credentials, timeout: timeout)
  }

  /// The most the extension downloads for this item (the same caps as the notification attachment).
  public var byteCap: Int { AttachmentPolicy.byteCap(mediaType: kind.rawValue) ?? AttachmentPolicy.imageCap }
}

/// The hand-over of the ordered media list between the two extensions. The payload is sealed, so the service
/// extension decides what goes into the clear `userInfo` and the content extension reads it back through the
/// same checks (artifact references only, known kinds only, a short list).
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
  private static let nonMediaTypes: Set<String> = [
    AttachmentPolicy.liveMediaType, LiveGrant.mediaType, ControlsGrant.mediaType, "ICON",
  ]

  /// Payload order, only the kinds the extension can show and only web URLs.
  public static func items(for payload: PushPayload) -> [MediaItem] { parse(for: payload).items }

  public static func parse(for payload: PushPayload) -> Parsed {
    // The hub's `media` list is in `att` order with the live entries left out: its index counts only the four media
    // kinds. A hint whose kind disagrees with the attachment is ignored. An item still being made has no entry in it.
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
      var entry = ["kind": item.pending ? item.kind.pendingWire : item.kind.rawValue, "path": item.path]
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
      guard let (kind, pending) = MediaItem.Kind.of(wire: upper) else {
        drops.append(Drop(kind: "other", reason: .unknownKind))
        continue
      }
      guard HubRoute.artifactId(of: raw) != nil else {
        drops.append(Drop(kind: kind.rawValue, reason: .badPath))
        continue
      }
      if result.count == maxItems {
        drops.append(Drop(kind: kind.rawValue, reason: .overLimit))
        continue
      }
      result.append(MediaItem(kind: kind, path: raw, bytes: entry.bytes, pending: pending))
    }
    return Parsed(items: result, drops: drops)
  }
}

/// The strip's geometry, shared with the view so the tests can pin that a full strip scrolls instead of clipping.
public enum MediaStripMetrics {
  public static let tileWidth: Double = 84
  public static let spacing: Double = 8

  public static func contentWidth(tiles: Int) -> Double {
    guard tiles > 0 else { return 0 }
    return Double(tiles) * tileWidth + Double(tiles - 1) * spacing + 2 * PanelMargins.side
  }
}

public enum MediaTileKind: Equatable {
  case live, still, gif, clip, audio, otherStill
  /// The review frame with its boxes: first in the strip, present when the push names a review that can be read.
  case review
}

public struct MediaTile: Equatable {
  /// `live`, or `m<index>` of the item in the hand-over list.
  public let id: String
  public let kind: MediaTileKind
  /// nil for the live tile.
  public let item: MediaItem?
  /// The tile whose picture stands in for this one while it has none of its own (a GIF, a clip, live).
  public let posterID: String?
  /// The camera's name on a live tile, when the push has two live cameras and names this one (planning#1249).
  public var name: String?
  /// The picture the hub is still making: when it comes it takes the place of the still (`arrived`).
  var takesStillPlace = false
}

/// What the phone has of a tile's own file.
public enum MediaTileState: Equatable {
  case loading
  case ready(URL)
  case failed
  /// 404 unknown|expired or 410: the media is gone. Never fetched again, not even on a tap.
  case gone
}

/// What the strip under the main pane shows, and what the pane shows first.
public struct MediaTileModel: Equatable {
  public let tiles: [MediaTile]

  /// The still, never live: the extension never starts a live view on its own. A push whose only media is live
  /// has nothing else to show, so live is the default only then.
  public var defaultID: String? {
    tiles.first { $0.kind == .review }?.id ?? usualFirstID
  }

  /// What the pane shows first in a notification with no review.
  var usualFirstID: String? {
    let usual = tiles.filter { $0.kind != .review }
    return usual.first { $0.kind == .still }?.id ?? usual.first { $0.kind != .live }?.id ?? usual.first?.id
  }

  /// The tile a choice of the hub names (planning#1715), nil when the push has nothing of that kind.
  func tileID(opening choice: OpensOn) -> String? {
    let kinds: [MediaTileKind]
    switch choice {
    case .live: kinds = [.live]
    case .clip: kinds = [.clip, .gif]
    case .debug: kinds = [.review]
    }
    return kinds.lazy.compactMap { kind in tiles.first { $0.kind == kind }?.id }.first
  }

  /// `defaultID`, past a review that has nothing to put in the pane.
  func openingID(review: ReviewPhase) -> String? { review.canBeSelected ? defaultID : usualFirstID }

  /// The tiles fetched when the notification opens: the stills only. A GIF, a clip or audio is fetched when its tile is
  /// selected (planning#1432), so opening a notification never costs more than the pictures. One still being made is asked for
  /// on its own (`pendingTiles`).
  public var fetchedAtOpen: [MediaTile] {
    tiles.filter { $0.item?.kind == .image && $0.item?.pending != true }
  }

  /// One item is the pane itself: a strip of one tile would only repeat it.
  public var showsStrip: Bool { tiles.count > 1 }

  public func tile(id: String) -> MediaTile? { tiles.first { $0.id == id } }

  public static let reviewTileID = "review"

  /// The tile of the notification's own attachment, when the push listed no media and the attachment is all there is.
  public static let attachmentTileID = "attachment"
  public static let liveTileID = "live"
  /// The second live camera's tile (planning#1249). `liveTileID` is always the primary's.
  public static let secondLiveTileID = "live2"
  /// The notification's picture without the review's drawings, when the push brought no media at all.
  public static let pictureTileID = "picture"

  /// What the notification's own attachment is as a tile; nil for a kind that is not a file.
  public static func attachmentTileKind(_ kind: AttachmentPolicy.MediaKind) -> MediaTileKind? {
    switch kind {
    case .image: return .still
    case .gif: return .gif
    case .video: return .clip
    case .audio: return .audio
    case .live: return nil
    }
  }

  /// This model with the review tile in front, the other tiles and their order untouched; the same model when it already
  /// has one. Until its frame is there it borrows the picture already known (`borrowers`).
  ///
  /// `attachment` is the notification's own attachment when the pane was showing it without a tile (a push with no media
  /// list): the review frame takes the pane, so the attachment gets a tile, where the still would be, and stays one tap
  /// away. A push with a media list already has its tiles and takes none.
  ///
  /// The review is never alone: the devices, the content and the questions are under the other pictures, and a review that
  /// failed is read again from its tile. With nothing else to show, the picture tile stands beside it.
  public func addingReview(attachment: MediaTileKind? = nil) -> MediaTileModel {
    guard !tiles.contains(where: { $0.kind == .review }) else { return self }
    var rest = tiles
    if let attachment, attachment != .live, attachment != .review, !tiles.contains(where: { $0.item != nil }) {
      let own = MediaTile(id: MediaTileModel.attachmentTileID, kind: attachment, item: nil, posterID: nil)
      rest.insert(own, at: rest.firstIndex { $0.kind != .live } ?? rest.count)
    }
    let still = rest.first { $0.kind == .still }?.id
    if rest.isEmpty { rest = [MediaTile(id: MediaTileModel.pictureTileID, kind: .still, item: nil, posterID: nil)] }
    return MediaTileModel(tiles: [MediaTile(id: MediaTileModel.reviewTileID, kind: .review, item: nil, posterID: still)] + rest)
  }

  /// Whether an answer of the live exchange (the pass, or its failure) still has a place on screen: only while the live
  /// tile is the selected one. The viewer, or the review frame arriving, may have taken the pane while it ran.
  public static func liveAnswerIsShown(of tile: String = liveTileID, selected: String?) -> Bool { selected == tile }

  /// Whether showing the live tile `id` again leaves the pane alone: its view is the one attached there. What lands around it (a
  /// still, a frame) never restarts it; whoever means to open it again ends the open first.
  public static func keepsLiveView(of id: String, open: String?, attached: Bool) -> Bool { attached && open == id }

  /// What the pane shows, as one word: the same again leaves it alone, so a clip or a GIF that plays goes on. The poster is part
  /// of it only while the tile has no file of its own.
  public static func paneSignature(of id: String, state: MediaTileState?, poster: URL?) -> String {
    if case .ready(let url)? = state { return "\(id)|ready|\(url.lastPathComponent)" }
    return "\(id)|\(state.map { "\($0)" } ?? "-")|\(poster?.lastPathComponent ?? "-")"
  }

  /// The tiles that show the still `id` in place of a picture of their own. The review does so only until its frame is
  /// there: a still that lands later must not cover it.
  public func borrowers(of id: String, reviewReady: Bool) -> [MediaTile] {
    tiles.filter { $0.posterID == id && !($0.kind == .review && reviewReady) }
  }

  /// What a step of the review does to the pane.
  public enum PaneChange: Equatable {
    /// The picture the viewer picked keeps it.
    case stay
    /// The same tile, with the picture that just arrived.
    case redraw
    case select(String)
  }

  /// A review that arrives never takes the pane, one that cannot be read gives it back, and only a tap on the failed tile,
  /// which reads again, takes it.
  public func paneChange(on phase: ReviewPhase, selected: String?) -> PaneChange {
    switch phase {
    case .absent: return .stay
    case .loading: return .select(MediaTileModel.reviewTileID)
    case .ready: return selected == MediaTileModel.reviewTileID || selected == MediaTileModel.pictureTileID ? .redraw : .stay
    case .failed, .gone, .denied:
      guard selected == MediaTileModel.reviewTileID, let first = usualFirstID else { return .stay }
      return .select(first)
    }
  }

  public static func build(items: [MediaItem], hasLive: Bool) -> MediaTileModel {
    build(items: items, liveNames: hasLive ? [nil] : [])
  }

  /// Order: the live cameras, the still, the GIF, the clip, the audio, then the other stills in hub order.
  ///
  /// `liveNames` has one entry per live camera, the primary first; past `LiveCameras.maximum` they are ignored. Only the
  /// primary borrows the still: it is that camera's picture.
  public static func build(items: [MediaItem], liveNames: [String?]) -> MediaTileModel {
    // A picture that is there is shown before one still being made.
    let lateIndex = items.firstIndex { $0.kind == .image && $0.pending }
    let stillIndex = items.firstIndex { $0.kind == .image && !$0.pending } ?? lateIndex
    let stillID = stillIndex.map { "m\($0)" }
    var media: [(rank: Int, index: Int, tile: MediaTile)] = []
    for (index, item) in items.enumerated() {
      let id = "m\(index)"
      switch item.kind {
      case .image:
        let isStill = index == stillIndex
        let tile = MediaTile(
          id: id, kind: isStill ? .still : .otherStill, item: item, posterID: nil, takesStillPlace: index == lateIndex)
        media.append((isStill ? 0 : 4, index, tile))
      case .gif:
        media.append((1, index, MediaTile(id: id, kind: .gif, item: item, posterID: stillID)))
      case .video:
        media.append((2, index, MediaTile(id: id, kind: .clip, item: item, posterID: stillID)))
      case .audio:
        media.append((3, index, MediaTile(id: id, kind: .audio, item: item, posterID: nil)))
      }
    }
    var tiles = media.sorted { ($0.rank, $0.index) < ($1.rank, $1.index) }.map(\.tile)
    let live = zip(LiveCameras.tileIDs, liveNames).map { id, name in
      MediaTile(id: id, kind: .live, item: nil, posterID: id == liveTileID ? stillID : nil, name: name)
    }
    tiles.insert(contentsOf: live, at: 0)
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

  /// Moves a finished download into the cache as `name`; the download's own folder goes in every case. Nil, and no file, when
  /// `slot`, the hub it came from, was purged since `readAt`, the moment the credential of the download was loaded.
  public static func keep(_ download: URL, as name: String, in directory: URL, of slot: PushSlot, readAt: Date) throws -> URL? {
    let manager = FileManager.default
    defer { try? manager.removeItem(at: download.deletingLastPathComponent()) }
    let destination = directory.appendingPathComponent(name)
    var moved: Result<URL, Error>?
    SlotCaches.writeMediaCache(directory, purgeOf: slot, readAt: readAt) {
      moved = Result {
        try manager.createDirectory(
          at: directory, withIntermediateDirectories: true,
          attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        if manager.fileExists(atPath: destination.path) { try manager.removeItem(at: destination) }
        try manager.moveItem(at: download, to: destination)
        return destination
      }
    }
    return try moved?.get()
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

/// Short texts of the content extension, from the app's locale files through `NativeText`.
public enum MediaText {
  public enum Label: String { case live, gif, clip, audio, unavailable, gone, retry, soundOn, soundOff
    var key: String { rawValue }
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("media.\(label.key)", preferredLanguages: preferredLanguages)
  }

}
