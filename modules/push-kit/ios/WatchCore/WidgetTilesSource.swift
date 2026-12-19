import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The `device-tiles` and `running` sources of the widget engine (planning#1399): the hub's common tile (the one every
// surface draws, planning#1282) as items a tree repeats over. They live in WatchCore because the tile model does.

public enum WidgetTileItems {
  static func ink(_ tone: GlyphTone) -> WidgetInk {
    switch tone {
    case .success: return .success
    case .warning: return .warning
    case .danger: return .danger
    case .primary: return .primary
    case .info: return .info
    case .muted: return .muted
    }
  }

  /// The fields a tree binds for a tile: `name`, `stateText`, `value`, `icon` (a catalog key), `tone`, `state`, `guarded`.
  public static func item(_ tile: WatchTile) -> WidgetItem {
    var item: WidgetItem = [
      "name": .text(tile.name), "stateText": .text(tile.stateText), "icon": .text(tile.icon),
      "tone": .ink(ink(tile.tone)), "state": .text(tile.state), "guarded": .flag(tile.guarded),
    ]
    if let value = tile.value { item["value"] = .text(value) }
    return item
  }

  /// The running look of a tile as items fields: a title and icon, the tone, the phase, the timer (counts down to the end
  /// or up from the start, drawn live by the system), the end line, the progress and the energy.
  public static func running(
    _ tile: WatchTile, metric: WatchRunningMetric, now: Date, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WidgetItem {
    let snapshot = WatchDeviceSnapshot(tile: tile, readAt: now.timeIntervalSince1970)
    let look = WatchRunningLook.make(
      entry: snapshot, metric: metric, now: now.timeIntervalSince1970, lastReadFailed: false,
      preferredLanguages: preferredLanguages)
    var item: WidgetItem = [
      "title": .text(look.title), "icon": .text(look.icon), "tone": .ink(ink(look.tone)),
      "running": .flag(look.phase == .running),
    ]
    switch look.primary {
    case .countdown(let end, _): item["timer"] = .countdown(Date(timeIntervalSince1970: end))
    case .elapsed(let start): item["timer"] = .elapsed(Date(timeIntervalSince1970: start))
    case .text(let text): item["timer"] = .text(text)
    }
    if let end = look.endText { item["endText"] = .text(end) }
    if let progress = look.progress { item["progress"] = .number(progress) }
    if let energy = look.energyText { item["energy"] = .text(energy) }
    return item
  }
}

/// The hub's tiles for a list of devices (`deviceTiles.getTiles`), in the order asked; a device the hub does not show
/// is simply absent.
public protocol WidgetTilesSource: Sendable {
  func tiles(deviceIds: [Int]) async -> [WatchTile]
}

public struct HubWidgetTilesSource: WidgetTilesSource, @unchecked Sendable {
  private let credentials: ApiCredentials?
  private let http: HTTPSending
  private let languages: [String]

  public init(
    credentials: ApiCredentials?, http: HTTPSending = URLSessionHTTP(),
    languages: [String] = Locale.preferredLanguages
  ) {
    self.credentials = credentials
    self.http = http
    self.languages = languages
  }

  public func tiles(deviceIds: [Int]) async -> [WatchTile] {
    guard let credentials, !credentials.isExpired(at: Date()) else { return [] }
    var found: [WatchTile] = []
    for batch in WatchTilesWire.batches(deviceIds) {
      guard
        let request = WatchTilesWire.batchRequest(
          hub: credentials.endpoint, token: credentials.token, deviceIds: batch,
          locale: WatchTilesWire.locale(preferredLanguages: languages), ifChangedSince: nil),
        let response = try? await http.exchange(request),
        case .tiles(let answered, _) = WatchTilesWire.decodeBatch(status: response.status, data: response.body, expected: batch.count)
      else { continue }
      found += answered.compactMap { $0 }
    }
    return found
  }
}

extension WidgetData {
  /// The data of a `device-tiles` or `running` source: one item per tile, under `<key>.items`.
  public func with(
    tilesFor source: WidgetSource, tiles: [WatchTile], now: Date, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> WidgetData {
    var next = self
    let limit = min(source.limit ?? WidgetBounds.maxListLimit, WidgetBounds.maxListLimit + 1)
    let shown = Array(tiles.prefix(limit))
    next.collections["\(source.key).items"] =
      source.kind == .running
      ? shown.map { WidgetTileItems.running($0, metric: .remaining, now: now, preferredLanguages: preferredLanguages) }
      : shown.map(WidgetTileItems.item)
    next.records[source.key] = shown.first.map(WidgetTileItems.item) ?? [:]
    return next
  }
}
