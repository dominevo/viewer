import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// Runs one command of a Devices widget (planning#1399, phase 2).
///
/// The widget draws a command it was handed at timeline time; what it runs is decided HERE, against a tile read at tap time:
/// a command the tile no longer offers is `.refused(.stale)` and nothing is sent, a relative step is resolved against the value
/// the tile reports now, and a guarded command runs only when the caller says the phone was unlocked (`unlocked` is passed in,
/// never inferred: only `RunGuardedTileCommandIntent` passes `true`). The hub re-checks the caller's rights on `run`.
public enum WidgetTileCommand {
  public static func run(
    command: WidgetCommand, unlocked: Bool, credentials: ApiCredentials, http: HTTPSending, log: PushKitLog? = nil,
    signedInSlot: String? = nil
  ) async -> WidgetPrimaryAction.Outcome {
    func drop(_ reason: String, _ outcome: WidgetPrimaryAction.Outcome) -> WidgetPrimaryAction.Outcome {
      log?.warning("device command not run", ["reason": reason, "action": command.action])
      return outcome
    }
    // A command read from one hub never runs on another: its device id means nothing there. A command no viewer read
    // stamped (a stale entry, a hand-made string) is refused the same way. Nothing is read or sent.
    guard let slot = command.slot else { return drop("unstamped", .unavailable) }
    if slot != signedInSlot { return drop("other-hub", .unavailable) }
    if command.guarded, !unlocked { return drop("guarded-without-unlock", .needsApp) }
    guard case .device(let deviceId) = command.ref else { return drop("action-ref-unsupported", .needsApp) }
    guard let tile = await WidgetPrimaryAction.tile(deviceId: deviceId, credentials: credentials, http: http) else {
      return drop("tile-unreadable", .unavailable)
    }
    // A stale command (here or at the hub) is "re-read and redraw", not a fault: an info line, and the caller reloads.
    guard let offer = WidgetTileControls.offer(tile: tile, command: command) else {
      log?.info("device command stale", ["reason": "stale", "action": command.action])
      return .refused(.stale)
    }
    guard
      let send = WatchTilesWire.runRequest(
        hub: credentials.endpoint, token: credentials.token, tile: tile, action: command.action, value: offer.value,
        unlocked: unlocked, locale: WatchTilesWire.locale()),
      let result = try? await http.exchange(send)
    else { return drop("request-failed", .unavailable) }
    switch WatchTilesWire.decodeRun(status: result.status, data: result.body) {
    case .done: return .done
    case .refused(.stale):
      log?.info("device command stale", ["reason": "hub-refused-stale", "action": command.action])
      return .refused(.stale)
    case .refused(let reason): return drop("hub-refused-\(reason.rawValue)", .refused(reason))
    case .unavailable, .unpaired: return drop("hub-unavailable", .unavailable)
    }
  }
}
