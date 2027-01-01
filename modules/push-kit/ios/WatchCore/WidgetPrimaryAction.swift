import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// A design widget's `primaryAction` tap (planning#1353), on the tile the hub shows for the bound device.
///
/// What a widget may run and what it must hand to the app is decided here, once:
/// a widget cannot confirm and cannot prove the phone is unlocked, so a LOCK, a gate, a garage door or an ALARM
/// (every tile the hub marks `guarded`, or whose action asks a `confirm`) is never run from the home screen. Its tap
/// opens the device page, where the confirm lives. The same goes for an action that needs input or runs on the client.
/// Only a plain action (a light, a switch, a scene) is run, through the same `deviceTiles.run` the watch row uses.
public enum WidgetTapPlan: Equatable {
  /// The tap opens the app through the widget URL.
  case open
  /// The tap runs the device's primary action in the extension.
  case run(deviceId: Int)

  public static func resolve(design: WidgetDesign, tile: WatchTile?) -> WidgetTapPlan {
    guard design.tap == .primaryAction, let id = design.primaryDeviceId, id > 0, let tile, canRun(tile) else {
      return .open
    }
    return .run(deviceId: id)
  }

  /// A tile a widget may run: it has a primary the extension can send, and nothing to confirm.
  public static func canRun(_ tile: WatchTile) -> Bool {
    guard let primary = tile.primary, tile.runnable && !tile.needsConfirm && !tile.opensPhone else { return false }
    return WidgetAsk.word(primary.id, .none, on: tile) == nil
  }
}

public enum WidgetPrimaryAction {
  public enum Outcome: Equatable {
    case done
    /// The tile cannot be run from a widget (it asks, or has no action): the app is the place.
    case needsApp
    case refused(WatchRunRefusal)
    case unavailable

    /// The flag form: what is kept for the app's diagnostics.
    public var flag: (outcome: WidgetActionOutcomeFlag.Outcome, reason: String?) {
      switch self {
      case .done: return (.done, nil)
      case .needsApp: return (.needsApp, nil)
      case .refused(let reason): return (.refused, reason.rawValue)
      case .unavailable: return (.unavailable, nil)
      }
    }
  }

  /// The device's tile as the hub shows it to this credential; nil when it cannot be read or is not visible.
  /// `ownValue` is the value a Devices widget cell was drawn with (planning#1640): the tile read at tap time is that same tile.
  public static func tile(deviceId: Int, ownValue: String? = nil, credentials: ApiCredentials, http: HTTPSending) async -> WatchTile? {
    guard
      let read = WatchTilesWire.batchRequest(
        hub: credentials.endpoint, token: credentials.token, deviceIds: [deviceId], locale: WatchTilesWire.locale(),
        ifChangedSince: nil, choices: ownValue.map { [deviceId: $0] } ?? [:]),
      let answer = try? await http.exchange(read),
      case .tiles(let tiles, _) = WatchTilesWire.decodeBatch(status: answer.status, data: answer.body, expected: 1)
    else { return nil }
    return tiles.first ?? nil
  }

  /// Reads the device's tile and runs its primary action. The tile is read again here (never trusted from the timeline
  /// entry): a device that became guarded since the entry was drawn is not run.
  public static func run(deviceId: Int, credentials: ApiCredentials, http: HTTPSending) async -> Outcome {
    let locale = WatchTilesWire.locale()
    guard let tile = await tile(deviceId: deviceId, credentials: credentials, http: http) else { return .unavailable }
    guard WidgetTapPlan.canRun(tile) else { return .needsApp }
    guard
      let send = WatchTilesWire.runRequest(
        hub: credentials.endpoint, token: credentials.token, tile: tile, locale: locale),
      let result = try? await http.exchange(send)
    else { return .unavailable }
    switch WatchTilesWire.decodeRun(status: result.status, data: result.body) {
    case .done: return .done
    case .refused(let reason): return .refused(reason)
    case .unavailable, .unpaired: return .unavailable
    }
  }
}
