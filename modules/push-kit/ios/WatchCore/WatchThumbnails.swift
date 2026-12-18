import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the camera thumbnails (planning#1342 slice 2): the cache-only snapshot request, what its answer
/// means, and the board that decides when a thumbnail is asked for. No network, no UI, no clock.
///
/// The request is ALWAYS `cached=1`: the hub answers from its held frame and never captures or wakes a camera. A read
/// happens once per refresh epoch (the page's refresh button or scene refresh bumps the epoch); there is no timer.

/// One thumbnail variant: the same camera at another width is another picture (and another ETag).
public struct WatchThumbnailKey: Hashable, Sendable {
  public let deviceId: Int
  public let width: Int

  public init(deviceId: Int, width: Int) {
    self.deviceId = deviceId
    self.width = width
  }
}

/// What the snapshot route came back with.
public enum WatchThumbnailAnswer: Equatable {
  /// 200: the bytes follow, with the entity tag the hub gave (nil when it sent none).
  case image(etag: String?)
  /// 304: the held picture is still the current one.
  case notModified
  /// 204 + `X-Snapshot: none` (or no such camera): the hub holds no frame. The tile shows its symbol.
  case none
  /// The credential may not read it.
  case unauthorized
  /// Any other status, or no answer: nothing is drawn from it and nothing retries before the next refresh.
  case failed
}

public enum WatchThumbnailWire {
  /// The widths the hub's ladder serves for the watch.
  public static let widths = [160, 240, 320]

  /// The smallest rung that covers `points` at `scale`, the widest when none does.
  public static func width(points: Double, scale: Double) -> Int {
    let pixels = points * max(scale, 1)
    return widths.first { Double($0) >= pixels } ?? widths[widths.count - 1]
  }

  /// `GET /addon/snapshot/media/<deviceId>.jpg?cached=1&w=<width>` with the watch's token. A held ETag goes as
  /// `If-None-Match`. nil for an id or width the route would not accept.
  public static func request(
    hub: URL, token: String, key: WatchThumbnailKey, ifNoneMatch: String?, timeout: TimeInterval = 15
  ) -> URLRequest? {
    guard key.deviceId > 0, widths.contains(key.width),
      let path = HubRoute.encodedPath(.snapshot, segments: ["media", "\(key.deviceId).jpg"]),
      var request = WatchHubWire.json(
        WatchHubWire.request(
          hub, path: path,
          query: [URLQueryItem(name: "cached", value: "1"), URLQueryItem(name: "w", value: String(key.width))],
          method: "GET"),
        body: nil, bearer: token)
    else { return nil }
    if let ifNoneMatch, !ifNoneMatch.isEmpty { request.setValue(ifNoneMatch, forHTTPHeaderField: "If-None-Match") }
    request.timeoutInterval = timeout
    return request
  }

  /// `etag` is the `ETag` header; `hasBody` whether a 200 carried bytes (an empty 200 is not a picture).
  public static func decode(status: Int, etag: String?, hasBody: Bool) -> WatchThumbnailAnswer {
    switch status {
    case 200: return hasBody ? .image(etag: etag.flatMap { $0.isEmpty ? nil : $0 }) : .failed
    case 304: return .notModified
    case 204, 404: return .none
    case 401, 403: return .unauthorized
    default: return .failed
    }
  }
}

/// What a thumbnail slot draws.
public enum WatchThumbnailLook: Equatable {
  /// Not asked yet: the symbol, as for a placeholder, without claiming there is no picture.
  case unknown
  case image
  case placeholder
}

/// What to do for one `begin`.
public enum WatchThumbnailPlan: Equatable {
  /// Already asked in this epoch (in flight or settled): nothing is sent, so a render loop cannot become a retry loop.
  case skip
  case fetch(ifNoneMatch: String?)
}

/// What the caller does with a settled answer.
public enum WatchThumbnailEffect: Equatable {
  /// Decode and keep the new bytes under this entity tag.
  case store(etag: String?)
  /// The held picture stays.
  case keep
  /// Draw the symbol; the held picture, if any, is dropped.
  case drop
}

/// The per-key state: whether a picture is held, under which tag, and the last epoch it was asked in.
public struct WatchThumbnailBoard: Equatable {
  private struct Entry: Equatable {
    var etag: String?
    var held = false
    var placeholder = false
    var askedIn: Int?
  }

  private var entries: [WatchThumbnailKey: Entry] = [:]

  public init() {}

  public func look(_ key: WatchThumbnailKey) -> WatchThumbnailLook {
    guard let entry = entries[key] else { return .unknown }
    if entry.held { return .image }
    return entry.placeholder ? .placeholder : .unknown
  }

  /// A picture that was already on disk when the app started, with its tag.
  public mutating func seed(_ key: WatchThumbnailKey, etag: String?) {
    var entry = entries[key] ?? Entry()
    entry.held = true
    entry.etag = etag
    entry.placeholder = false
    entries[key] = entry
  }

  /// The asks of this epoch: once per key. A tag goes only with a picture that is held.
  public mutating func begin(_ key: WatchThumbnailKey, epoch: Int) -> WatchThumbnailPlan {
    var entry = entries[key] ?? Entry()
    if entry.askedIn == epoch { return .skip }
    entry.askedIn = epoch
    entries[key] = entry
    return .fetch(ifNoneMatch: entry.held ? entry.etag : nil)
  }

  public mutating func finish(_ key: WatchThumbnailKey, _ answer: WatchThumbnailAnswer) -> WatchThumbnailEffect {
    var entry = entries[key] ?? Entry()
    defer { entries[key] = entry }
    switch answer {
    case .image(let etag):
      entry.held = true
      entry.etag = etag
      entry.placeholder = false
      return .store(etag: etag)
    case .notModified:
      // A 304 without a picture held cannot happen (the tag is sent only with one); treat it as nothing known.
      return entry.held ? .keep : .drop
    case .none:
      entry.held = false
      entry.etag = nil
      entry.placeholder = true
      return .drop
    case .unauthorized:
      entry.placeholder = !entry.held
      return entry.held ? .keep : .drop
    case .failed:
      // A failure to serve says nothing about the camera: the held picture stays, an empty slot stays unknown.
      return .keep
    }
  }
}

/// How much the disk keeps.
public enum WatchThumbnailPolicy {
  public static let maxEntries = 48

  /// The keys to delete so at most `maxEntries` remain, oldest use first.
  public static func evictions(_ entries: [(key: WatchThumbnailKey, lastUsed: Double)]) -> [WatchThumbnailKey] {
    guard entries.count > maxEntries else { return [] }
    return entries.sorted { $0.lastUsed < $1.lastUsed }.prefix(entries.count - maxEntries).map(\.key)
  }

  /// The key a cache file belongs to (`<deviceId>-<width>.jpg` or `.etag`); nil for any other name.
  public static func key(fileName: String) -> WatchThumbnailKey? {
    let parts = fileName.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 2, parts[1] == "jpg" || parts[1] == "etag" else { return nil }
    let numbers = parts[0].split(separator: "-", omittingEmptySubsequences: false)
    guard numbers.count == 2, let deviceId = Int(numbers[0]), let width = Int(numbers[1]) else { return nil }
    return WatchThumbnailKey(deviceId: deviceId, width: width)
  }

  /// The files to delete from what the folder holds, so files left by a previous run count toward the cap. A key's
  /// last use is the newer of its files' modification time and `used` (memory hits do not touch the file). Both
  /// files of an evicted key go; names that are not cache files are left alone.
  public static func evictions(
    files: [(name: String, modified: Double)], used: [WatchThumbnailKey: Double] = [:]
  ) -> [String] {
    var lastUsed: [WatchThumbnailKey: Double] = [:]
    for file in files {
      guard let key = key(fileName: file.name) else { continue }
      lastUsed[key] = max(lastUsed[key] ?? file.modified, file.modified, used[key] ?? file.modified)
    }
    let doomed = Set(evictions(lastUsed.map { (key: $0.key, lastUsed: $0.value) }))
    return files.filter { key(fileName: $0.name).map(doomed.contains) ?? false }.map(\.name)
  }

  /// A directory name from the hub's id: nothing outside the unreserved set survives.
  public static func directoryName(hubId: String) -> String {
    let kept = hubId.unicodeScalars.map { scalar -> Character in
      let ok = (scalar.value >= 0x30 && scalar.value <= 0x39) || (scalar.value >= 0x41 && scalar.value <= 0x5A)
        || (scalar.value >= 0x61 && scalar.value <= 0x7A) || scalar == "-" || scalar == "_"
      return ok ? Character(scalar) : "_"
    }
    let name = String(kept.prefix(64))
    return name.isEmpty ? "hub" : name
  }
}
