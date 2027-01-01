import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The `device-tiles` and `running` sources of the widget engine (planning#1399): the hub's common tile (the one every
// surface draws, planning#1282) as items a tree repeats over. They live in WatchCore because the tile model does.

public enum DevicesDensity: String, Codable, CaseIterable, Sendable {
  case compact, extended
}

public enum WidgetTileItems {
  static func ink(_ tone: GlyphTone) -> WidgetInk {
    switch tone {
    case .success: return .success
    case .warning: return .warning
    case .danger: return .danger
    case .primary: return .primary
    case .info: return .info
    case .heat: return .heat
    case .muted: return .muted
    }
  }

  /// The most controls a device draws next to its name.
  static let maxControls = 2

  /// The fields a tree binds for a tile: `name`, `stateText`, `value`, `icon` (a catalog key), `tone`, `state`, `guarded`;
  /// and for the Devices widgets `primary` (the command a tap runs), `runnable`, `extended` and, in Extended only,
  /// `controls`. `slot` is the hub the tile was read from: every command is stamped with it, so a tap runs only while that
  /// hub is the signed-in one.
  public static func item(
    _ tile: WatchTile, density: DevicesDensity = .compact, languages: [String] = Locale.preferredLanguages, slot: String? = nil,
    allControls: Bool = false
  ) -> WidgetItem {
    var item: WidgetItem = [
      "name": .text(tile.name), "stateText": .text(tile.stateText), "icon": .text(tile.icon),
      "tone": .ink(ink(tile.tone)), "state": .text(tile.state), "guarded": .flag(tile.guarded),
      "extended": .flag(density == .extended),
    ]
    if let value = tile.value { item["value"] = .text(value) }
    // The Remote button (planning#1416): drawn only for a device whose hero offers a remote, and it opens the app, so the
    // command carries no action the hub runs.
    if tile.remote, case .device(let id) = tile.ref {
      item["remoteTarget"] = .command(WidgetCommand(ref: .device(id), action: "remote.open").stamped(slot: slot))
      item["remoteLabel"] = .text(NativeText.text("widget.remote.open", [:], preferredLanguages: languages))
      item["remote"] = .flag(true)
    } else {
      item["remote"] = .flag(false)
    }
    let primary = WidgetTileControls.primary(tile)?.stamped(slot: slot)
    item["runnable"] = .flag(primary != nil)
    if let primary { item["primary"] = .command(primary) }
    if density == .extended {
      item["controls"] = .controls(controls(tile, languages: languages, all: allControls).map { $0.stamped(slot: slot) })
    }
    return item
  }

  /// At most two controls. A level / speed / setpoint stepper is worth more than the Off / On pair (the cell's tap already
  /// switches the device), so the pair is dropped when a stepper is there.
  static func controls(_ tile: WatchTile, languages: [String], all keepAll: Bool = false) -> [WidgetControl] {
    var all = WidgetTileControls.controls(tile, languages: languages)
    let hasStepper = all.contains { if case .stepper = $0 { return true } else { return false } }
    if !keepAll, hasStepper, tile.primary.map({ ["turnOn", "turnOff"].contains($0.id) }) == true {
      all.removeAll { if case .buttons(let buttons) = $0 { return buttons.first?.id.hasPrefix("switch.") == true } else { return false } }
    }
    return keepAll ? all : Array(all.prefix(maxControls))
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
  /// The same under the caller's own value per device ("Values shown", planning#1640); a source that knows no choice answers
  /// as it always did.
  func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile]
}

extension WidgetTilesSource {
  public func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile] { await tiles(deviceIds: deviceIds) }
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

  public func tiles(deviceIds: [Int]) async -> [WatchTile] { await tiles(deviceIds: deviceIds, choices: [:]) }

  public func tiles(deviceIds: [Int], choices: [Int: String]) async -> [WatchTile] {
    guard let credentials, !credentials.isExpired(at: Date()) else { return [] }
    var found: [WatchTile] = []
    for batch in WatchTilesWire.batches(deviceIds) {
      guard
        let request = WatchTilesWire.batchRequest(
          hub: credentials.endpoint, token: credentials.token, deviceIds: batch,
          locale: WatchTilesWire.locale(preferredLanguages: languages), ifChangedSince: nil, choices: choices),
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
    tilesFor source: WidgetSource, tiles: [WatchTile], now: Date, density: DevicesDensity = .compact, slot: String? = nil,
    preferredLanguages: [String] = Locale.preferredLanguages, allControls: Bool = false
  ) -> WidgetData {
    var next = self
    let limit = min(source.limit ?? WidgetBounds.maxListLimit, WidgetBounds.maxListLimit + 1)
    let shown = Array(tiles.prefix(limit))
    func device(_ tile: WatchTile) -> WidgetItem {
      WidgetTileItems.item(tile, density: density, languages: preferredLanguages, slot: slot, allControls: allControls)
    }
    next.collections["\(source.key).items"] =
      source.kind == .running
      ? shown.map { WidgetTileItems.running($0, metric: .remaining, now: now, preferredLanguages: preferredLanguages) }
      : shown.map(device)
    next.records[source.key] = shown.first.map(device) ?? [:]
    return next
  }
}
