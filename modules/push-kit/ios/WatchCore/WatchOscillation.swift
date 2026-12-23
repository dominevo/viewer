import Foundation

// A fan's oscillation as the tile carries it (planning#1407): a STATE MIRROR the design's binds read (`tile.oscillation.<axis>.on`,
// `.span`, `.can.fromMinus`...). It carries no command: a press runs the command the design's own control holds. Every field is
// optional on the wire, and one that is not what it should be reads as "not known" (an unselected chip, the dash, a dimmed step),
// never as a made-up value.

public struct WatchTileOscillationAxis: Equatable {
  /// The axis switch; nil = the device reports none.
  public let on: Bool?
  /// The span, From and To groups apply / the angle group applies. A flag the hub did not send is false: the group stays hidden.
  public let sweeping: Bool
  public let fixed: Bool
  /// Ready words (`90`, `-45°`): the hub formats them, a surface never computes one. nil = not known.
  public let span: String?
  public let from: String?
  public let to: String?
  public let angle: String?
  /// Whether a step in that direction moves anything, by control: `fromMinus`, `fromPlus`, `toMinus`, `toPlus`, `angleMinus`,
  /// `anglePlus`. A direction the hub did not name is not true.
  public let can: [String: Bool]

  static func decode(_ value: Any?) -> WatchTileOscillationAxis? {
    guard let raw = value as? [String: Any] else { return nil }
    func word(_ key: String) -> String? { (raw[key] as? String).flatMap { $0.isEmpty ? nil : $0 } }
    var can: [String: Bool] = [:]
    for (key, flag) in raw["can"] as? [String: Any] ?? [:] { if let flag = flag as? Bool { can[key] = flag } }
    return WatchTileOscillationAxis(
      on: raw["on"] as? Bool, sweeping: raw["sweeping"] as? Bool ?? false, fixed: raw["fixed"] as? Bool ?? false, span: word("span"),
      from: word("from"), to: word("to"), angle: word("angle"), can: can)
  }
}

public struct WatchTileOscillation: Equatable {
  /// The summary flag: any axis oscillates (for a fan with a single flag, that flag); nil = not known.
  public let on: Bool?
  public let horizontal: WatchTileOscillationAxis?
  public let vertical: WatchTileOscillationAxis?

  /// nil for a tile that carries none (any device that is not a fan, or a hub that does not send it).
  static func decode(_ value: Any?) -> WatchTileOscillation? {
    guard let raw = value as? [String: Any] else { return nil }
    return WatchTileOscillation(
      on: raw["on"] as? Bool, horizontal: WatchTileOscillationAxis.decode(raw["horizontal"]),
      vertical: WatchTileOscillationAxis.decode(raw["vertical"]))
  }
}
