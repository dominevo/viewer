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
    // A command that asks first is answered on the device page, never from a widget: nothing is read or sent.
    if command.confirm != nil { return drop("needs-confirm", .needsApp) }
    guard let slot = command.slot else { return drop("unstamped", .unavailable) }
    if slot != signedInSlot { return drop("other-hub", .unavailable) }
    if command.guarded, !unlocked { return drop("guarded-without-unlock", .needsApp) }
    guard case .device(let deviceId) = command.ref else { return drop("action-ref-unsupported", .needsApp) }
    if let controlId = controlId(command.action) {
      return await runControl(
        controlId, deviceId: deviceId, command: command, unlocked: unlocked, credentials: credentials, http: http, log: log)
    }
    let tileStarted = Date()
    // A tile that stands in for a container is read through the container (planning#1420): the hub answers the stand-in
    // tile, with the choice the widget drew, and only that read names `choiceFrom` for the run below.
    let readId = command.choiceFrom ?? deviceId
    guard let tile = await WidgetPrimaryAction.tile(deviceId: readId, ownValue: command.ownValue, credentials: credentials, http: http) else {
      return drop("tile-unreadable", .unavailable)
    }
    let tileMs = LevelDevicesRead.milliseconds(since: tileStarted)
    // A stale command (here or at the hub) is "re-read and redraw", not a fault: an info line, and the caller reloads.
    guard let offer = WidgetTileControls.offer(tile: tile, command: command) else {
      log?.info("device command stale", ["reason": "stale", "action": command.action])
      return .refused(.stale)
    }
    guard
      let send = WatchTilesWire.runRequest(
        hub: credentials.endpoint, token: credentials.token, tile: tile, action: command.action, value: offer.value,
        unlocked: unlocked, locale: WatchTilesWire.locale(), ownValue: command.ownValue)
    else { return drop("request-failed", .unavailable) }
    let runStarted = Date()
    guard let result = try? await http.exchange(send) else { return drop("request-failed", .unavailable) }
    log?.info(
      "device command timing",
      ["tileMs": tileMs, "runMs": LevelDevicesRead.milliseconds(since: runStarted), "status": result.status])
    switch WatchTilesWire.decodeRun(status: result.status, data: result.body) {
    case .done: return .done
    case .refused(.stale):
      log?.info("device command stale", ["reason": "hub-refused-stale", "action": command.action])
      return .refused(.stale)
    case .refused(let reason): return drop("hub-refused-\(reason.rawValue)", .refused(reason))
    case .unavailable, .unpaired: return drop("hub-unavailable", .unavailable)
    }
  }

  /// The prefix a level design puts on the id of a control it runs (`control:cover.open`): such an action is not a tile
  /// action, so it never goes through `run`.
  static let controlPrefix = "control:"

  static func controlId(_ action: String) -> String? {
    action.hasPrefix(controlPrefix) && action.count > controlPrefix.count ? String(action.dropFirst(controlPrefix.count)) : nil
  }

  /// The controls whose `step` operand names an intent for the hub to resolve (never an angle computed here).
  static let stepIntentPrefix = "fan.oscillation."

  static func stepIsIntent(_ controlId: String) -> Bool { controlId.hasPrefix(stepIntentPrefix) }

  /// A control of a level design, run by its id through `runControl`: the hub resolves the control and applies the same guards and
  /// refusals as `run`. It does not refuse one that asks, so the tile is read first, as `run` does: a button drawn before its
  /// device began to ask is stale. A stop never asks and never waits for that read. A relative step is sent only for the controls the hub reads as an intent (`stepIsIntent`); for any other it has nothing to start from here, so it is left to the app.
  private static func runControl(
    _ controlId: String, deviceId: Int, command: WidgetCommand, unlocked: Bool, credentials: ApiCredentials, http: HTTPSending,
    log: PushKitLog?
  ) async -> WidgetPrimaryAction.Outcome {
    func drop(_ reason: String, _ outcome: WidgetPrimaryAction.Outcome) -> WidgetPrimaryAction.Outcome {
      log?.warning("device control not run", ["reason": reason, "control": controlId])
      return outcome
    }
    let value: WatchRunValue?
    switch command.operand {
    case .none: value = nil
    case .number(let number): value = .number(number)
    case .text(let text): value = .text(text)
    case .step(let count):
      // A step is the intent "one notch" only for a control the hub resolves as one (the oscillation controls take -1 / +1 and
      // pick the angle from the limits as they are now). For any other control the value is absolute: a step would be read as
      // that number, so it has nothing to start from here and is left to the app.
      guard stepIsIntent(controlId) else { return drop("step-without-value", .needsApp) }
      // The hub reads -1 / +1 as "one notch"; any other count is no intent it knows, so it is refused, never clamped.
      guard count == -1 || count == 1 else { return drop("step-not-one-notch", .needsApp) }
      value = .number(Double(count))
    }
    let started = Date()
    if !WidgetAsk.isStop(command.action) {
      guard let tile = await WidgetPrimaryAction.tile(deviceId: command.choiceFrom ?? deviceId, ownValue: command.ownValue, credentials: credentials, http: http) else {
        return drop("tile-unreadable", .unavailable)
      }
      guard tile.ref == .device(deviceId), WidgetAsk.word(command.action, command.operand, on: tile) == nil else {
        log?.info("device control stale", ["reason": "stale", "control": controlId])
        return .refused(.stale)
      }
    }
    let tileMs = LevelDevicesRead.milliseconds(since: started)
    let runStarted = Date()
    guard
      let send = WatchTilesWire.runControlRequest(
        hub: credentials.endpoint, token: credentials.token, deviceId: deviceId, controlId: controlId, value: value,
        unlocked: unlocked, locale: WatchTilesWire.locale(), choiceFrom: command.choiceFrom, ownValue: command.ownValue),
      let result = try? await http.exchange(send)
    else { return drop("request-failed", .unavailable) }
    log?.info(
      "device control timing",
      ["tileMs": tileMs, "runMs": LevelDevicesRead.milliseconds(since: runStarted), "status": result.status])
    switch WatchTilesWire.decodeRun(status: result.status, data: result.body) {
    case .done: return .done
    case .refused(.stale):
      log?.info("device control stale", ["reason": "hub-refused-stale", "control": controlId])
      return .refused(.stale)
    case .refused(let reason): return drop("hub-refused-\(reason.rawValue)", .refused(reason))
    case .unavailable, .unpaired: return drop("hub-unavailable", .unavailable)
    }
  }
}
