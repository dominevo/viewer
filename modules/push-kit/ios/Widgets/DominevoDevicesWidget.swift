import AppIntents
import WidgetKit

/// The command intents of the Devices widgets (planning#1399, phase 2). A button the design interpreter draws carries a
/// `WidgetCommand`; the host maps `device.run` to one of the two intents below, by the command's own `guarded` flag, and
/// `device.open` to a link.
///
/// Why two types: `authenticationPolicy` is static, so "needs the phone unlocked" is a property of the TYPE. A lock, a gate,
/// a garage door or an alarm (a command the tile marks guarded) is run only by `RunGuardedTileCommandIntent`, which iOS
/// refuses while the phone is locked; that is the whole authentication (no extra Face ID). `unlocked` is passed explicitly
/// to `WidgetTileCommand.run` and is `true` only there. The plain intent refuses a guarded command (`.needsApp`).
///
/// App Intents titles are read at BUILD time, so each is a string literal: the English text of its
/// `native.widget.intent.*` key (the push-kit plugin writes the translations; a spec checks every literal is in the table).

enum DevicesWidgetKinds {
  /// The widget kinds that draw device commands: reloaded after a command so the next entry shows the new state. The
  /// three Devices widgets (`DominevoDevicesWidgets.swift`) exist and carry exactly these kinds.
  static let all: [String] = [
    DominevoDesignWidget.kind, DominevoDeviceWidget.kind, DominevoDevicesGridWidget.kind, DominevoDevicesListWidget.kind,
  ]
}

enum DevicesCommandRunner {
  /// Reads the tile again, runs the command, keeps the outcome for the app's diagnostics and reloads the widgets. The command is
  /// in flight until then (`WidgetCommandsInFlight`): a timeline another command reloads meanwhile keeps this button's wait, and
  /// the reload below is the one that ends it, whatever the outcome.
  static func perform(json: String, unlocked: Bool) async {
    let started = Date()
    WidgetCommandsInFlight.process.begin(json)
    let outcome: WidgetPrimaryAction.Outcome
    if let command = WidgetCommand(json: json) {
      // The command names the server its tile was read from: a widget on another server runs its taps there.
      if let access = DesignHub.access(server: command.slot) {
        outcome = await WidgetTileCommand.run(
          command: command, unlocked: unlocked, credentials: access.credentials, http: URLSessionHTTP(), log: DesignHub.log,
          signedInSlot: access.slot)
      } else {
        DesignHub.log.warning("device command not run", ["reason": "no-credential", "action": command.action])
        outcome = .unavailable
      }
    } else {
      DesignHub.log.warning("device command not run", ["reason": "unreadable-parameter"])
      outcome = .unavailable
    }
    DesignHub.log.info("device command", [
        "outcome": outcome.flag.outcome.rawValue, "reason": outcome.flag.reason ?? "",
        "ms": Int(Date().timeIntervalSince(started) * 1000),
      ])
    DesignHub.log.flush()
    if let config = try? PushKitConfig.load(), let flag = WidgetActionOutcomeFlag(config: config) {
      flag.set(outcome.flag.outcome, reason: outcome.flag.reason)
    }
    WidgetCommandsInFlight.process.end(json)
    DevicesWidgetKinds.all.forEach { WidgetCenter.shared.reloadTimelines(ofKind: $0) }
  }
}

/// A command that needs nothing beyond the widget's own credential.
struct RunTileCommandIntent: AppIntent {
  static let title: LocalizedStringResource = "Run a device command"

  @Parameter(title: "Command") var command: String

  init() {}

  init(command: WidgetCommand) { self.command = command.json ?? "" }

  func perform() async throws -> some IntentResult {
    await DevicesCommandRunner.perform(json: command, unlocked: false)
    return .result()
  }
}

/// A command on a guarded device: iOS runs it only on an unlocked phone.
struct RunGuardedTileCommandIntent: AppIntent {
  static let title: LocalizedStringResource = "Run a locked device command"
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Command") var command: String

  init() {}

  init(command: WidgetCommand) { self.command = command.json ?? "" }

  func perform() async throws -> some IntentResult {
    await DevicesCommandRunner.perform(json: command, unlocked: true)
    return .result()
  }
}
