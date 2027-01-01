import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// A device a Devices widget was configured with, together with the hub it was picked on (planning#1399). The entity id
/// is `<slot>:<deviceId>`: a device id means nothing on another hub, so an id that does not name the signed-in hub is
/// never read and never run.
public struct DevicePick: Equatable, Hashable, Sendable {
  public let slot: String
  public let deviceId: Int

  public init(slot: String, deviceId: Int) {
    self.slot = slot
    self.deviceId = deviceId
  }

  public var id: String { "\(slot):\(deviceId)" }

  /// nil for a string that is not `<slot>:<deviceId>`. The device id is the part after the LAST colon.
  public init?(id: String) {
    guard let colon = id.lastIndex(of: ":"), colon != id.startIndex else { return nil }
    let slot = String(id[id.startIndex..<colon])
    guard let deviceId = Int(id[id.index(after: colon)...]), deviceId >= 0 else { return nil }
    self.init(slot: slot, deviceId: deviceId)
  }

  /// What a pick no list knows is shown as: its device id (`#12`), or the raw string when it is not a pick at all. A
  /// configuration is never silently emptied, so an unknown pick still names itself.
  public static func fallbackName(id: String) -> String { DevicePick(id: id).map { "#\($0.deviceId)" } ?? id }
}

/// What a configuration's picks come to under the signed-in hub.
public struct DevicePickResolution: Equatable, Sendable {
  /// The devices of the signed-in hub, in the order picked.
  public let deviceIds: [Int]
  /// Picks that name another hub (or no hub is signed in).
  public let foreign: Int
  /// Strings that are not a pick at all.
  public let unreadable: Int
}

public enum DevicePicks {
  public static func resolve(_ ids: [String], signedInSlot: String?) -> DevicePickResolution {
    var own: [Int] = []
    var foreign = 0
    var unreadable = 0
    for id in ids {
      guard let pick = DevicePick(id: id) else {
        unreadable += 1
        continue
      }
      if let signedInSlot, pick.slot == signedInSlot { own.append(pick.deviceId) } else { foreign += 1 }
    }
    return DevicePickResolution(deviceIds: own, foreign: foreign, unreadable: unreadable)
  }
}

/// The tiles a Devices widget draws: only the picks of the signed-in hub are asked of it.
public enum DevicesTilesRead {
  public struct Answer {
    public let deviceIds: [Int]
    public let tiles: [WatchTile]
  }

  /// A refused pick is logged once with counts (never an id or a name) and never asked of the hub; with nothing left to
  /// ask, the source is not called at all.
  public static func read(
    picks: [String], signedInSlot: String?, source: WidgetTilesSource, log: PushKitLog?, choices: [Int: String] = [:]
  ) async -> Answer {
    let resolved = DevicePicks.resolve(picks, signedInSlot: signedInSlot)
    if resolved.foreign > 0 || resolved.unreadable > 0 {
      log?.warning(
        "devices widget picks refused",
        [
          "foreign": resolved.foreign, "unreadable": resolved.unreadable, "kept": resolved.deviceIds.count,
          "signedIn": signedInSlot != nil,
        ])
    }
    guard !resolved.deviceIds.isEmpty else { return Answer(deviceIds: [], tiles: []) }
    return Answer(deviceIds: resolved.deviceIds, tiles: await source.tiles(deviceIds: resolved.deviceIds, choices: choices))
  }
}
