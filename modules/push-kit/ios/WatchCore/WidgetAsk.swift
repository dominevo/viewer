import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// What a widget's command asks before it runs (planning#1422). A widget cannot ask, so such a command carries its question as
/// `confirm` and opens the device's page (`WidgetDeepLink.effectiveAction`): being on an unlocked phone is not an answer.
///
/// Read from the tile the command belongs to, and the only place that decides it: for the controls the phone builds from a tile
/// (`WidgetTileControls`), for the commands of a design the hub drew (`LevelData`, which may come from a hub that did not mark them
/// yet), and again at tap time against a tile read then: `WidgetTileControls.offer` for an action of the tile, and
/// `WidgetTileCommand` for a control of a design. A stop alone is sent without that read: it never asks.
enum WidgetAsk {
  /// It asks, and no word says what: the page opens without a prompt and nothing runs.
  static let unnamed = ""

  /// The question of `action` on this tile, as the hub's confirmation word; nil when it runs at once.
  static func word(_ action: String, _ operand: WidgetOperand, on tile: WatchTile) -> String? {
    let verb = verb(action)
    if isWayIn(tile) { return movement(verb, operand) }
    // `cancel` is what an alarm offers while it is arming: the hub runs a disarm.
    if tile.kind == "alarm", ["disarm", "cancel"].contains(verb) || operand == .text("disarmed") { return WatchTileConfirm.disarm.rawValue }
    return tile.primary.flatMap { $0.id == verb ? $0.confirm?.rawValue : nil }
  }

  /// The last word of an action: `close` and `control:cover.close` are the same movement.
  private static func verb(_ action: String) -> String {
    action.split(whereSeparator: { $0 == "." || $0 == ":" }).last.map(String.init) ?? action
  }

  static func isStop(_ action: String) -> Bool { verb(action) == "stop" }

  /// The same command with its question. One that carries a question already, or only opens the page, is left as it is.
  static func marked(_ command: WidgetCommand, on tile: WatchTile) -> WidgetCommand {
    guard command.confirm == nil, command.action != LevelData.openAction else { return command }
    return command.asking(word(command.action, command.operand, on: tile))
  }

  /// A cover that lets somebody in: the covers the hub guards (a garage door, a gate), one whose primary asks, and a motorised
  /// door by its role, which a hub may not mark yet.
  private static func isWayIn(_ tile: WatchTile) -> Bool {
    tile.kind == "cover" && (tile.guarded || tile.role == "door" || tile.primary?.needsConfirm == true)
  }

  /// Stop never asks. Any other movement does; only a full opening or closing has a word.
  private static func movement(_ verb: String, _ operand: WidgetOperand) -> String? {
    switch (verb, operand) {
    case ("stop", _): return nil
    case ("open", _), ("setPosition", .number(100)): return WatchTileConfirm.garageOpen.rawValue
    case ("close", _), ("setPosition", .number(0)): return WatchTileConfirm.garageClose.rawValue
    default: return unnamed
    }
  }
}
